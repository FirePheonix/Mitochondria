//! Running a job inside a pseudo-terminal (ConPTY on Windows, openpty on
//! Unix, Android and the Linux box), so full-screen programs work and input
//! can be typed into the job.

use std::io::{Read, Write};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use portable_pty::{CommandBuilder, MasterPty, PtySize, native_pty_system};
use tokio::sync::{mpsc, oneshot};

/// Decodes a byte stream into text a piece at a time. A character split
/// across two reads is held back until the rest arrives, so it is never
/// mangled; bytes that can never be valid become U+FFFD.
#[derive(Default)]
pub struct Utf8Stream {
    pending: Vec<u8>,
}

impl Utf8Stream {
    pub fn push(&mut self, bytes: &[u8]) -> String {
        self.pending.extend_from_slice(bytes);
        let mut out = String::new();
        loop {
            match std::str::from_utf8(&self.pending) {
                Ok(s) => {
                    out.push_str(s);
                    self.pending.clear();
                    return out;
                }
                Err(e) => {
                    let ok = e.valid_up_to();
                    out.push_str(std::str::from_utf8(&self.pending[..ok]).unwrap_or_default());
                    match e.error_len() {
                        // An incomplete sequence at the end: wait for more.
                        None => {
                            self.pending.drain(..ok);
                            return out;
                        }
                        Some(n) => {
                            out.push('\u{FFFD}');
                            self.pending.drain(..ok + n);
                        }
                    }
                }
            }
        }
    }

    /// What is left at the end of the stream.
    pub fn finish(&mut self) -> String {
        let s = String::from_utf8_lossy(&self.pending).into_owned();
        self.pending.clear();
        s
    }
}

/// A process running in a pseudo-terminal.
pub struct PtyProc {
    pub pid: u32,
    /// Windows process handle, for the job's Job Object.
    pub raw_handle: Option<usize>,
    master: Arc<Mutex<Option<Box<dyn MasterPty + Send>>>>,
    input: std::sync::mpsc::Sender<Vec<u8>>,
    killer: Box<dyn portable_pty::ChildKiller + Send + Sync>,
    exit: oneshot::Receiver<Option<i32>>,
    output: Option<tokio::task::JoinHandle<()>>,
}

/// Start `cmd` (program, arguments, environment and directory are taken from
/// it) in a terminal of `cols` x `rows`. `emit` gets its output as text.
pub fn spawn(cmd: &std::process::Command, cols: u16, rows: u16, emit: impl Fn(String) + Send + 'static) -> Result<PtyProc, String> {
    let size = PtySize { rows: rows.max(1), cols: cols.max(1), pixel_width: 0, pixel_height: 0 };
    let pair = native_pty_system().openpty(size).map_err(|e| format!("could not open a terminal: {e}"))?;

    let mut b = CommandBuilder::new(cmd.get_program());
    b.args(cmd.get_args());
    for (k, v) in cmd.get_envs() {
        match v {
            Some(v) => b.env(k, v),
            None => b.env_remove(k),
        }
    }
    if let Some(d) = cmd.get_current_dir() {
        b.cwd(d);
    }
    let mut child = pair.slave.spawn_command(b).map_err(|e| format!("{e}"))?;
    // The child holds its end; ours must go or the reader never sees the end.
    drop(pair.slave);

    let pid = child.process_id().unwrap_or(0);
    #[cfg(windows)]
    let raw_handle = child.as_raw_handle().map(|h| h as usize);
    #[cfg(not(windows))]
    let raw_handle = None;
    let killer = child.clone_killer();

    let mut reader = pair.master.try_clone_reader().map_err(|e| format!("{e}"))?;
    let mut writer = pair.master.take_writer().map_err(|e| format!("{e}"))?;

    // Keystrokes go through one thread so they arrive in order and a stuck
    // job can't block the worker.
    let (input, input_rx) = std::sync::mpsc::channel::<Vec<u8>>();
    std::thread::spawn(move || {
        while let Ok(bytes) = input_rx.recv() {
            if writer.write_all(&bytes).and_then(|_| writer.flush()).is_err() {
                break;
            }
        }
    });

    let (bytes_tx, mut bytes_rx) = mpsc::unbounded_channel::<Vec<u8>>();
    let reply = input.clone();
    std::thread::spawn(move || {
        let mut buf = vec![0u8; 16 * 1024];
        let mut asked = false;
        loop {
            match reader.read(&mut buf) {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    let mut chunk = buf[..n].to_vec();
                    // Windows' terminal layer asks where the cursor is once at
                    // the start and waits for an answer; answer it here so a
                    // job with nobody attached still starts.
                    if cfg!(windows) && !asked && let Some(at) = chunk.windows(4).position(|w| w == b"\x1b[6n") {
                        asked = true;
                        chunk.drain(at..at + 4);
                        let _ = reply.send(b"\x1b[1;1R".to_vec());
                    }
                    if bytes_tx.send(chunk).is_err() {
                        break;
                    }
                }
            }
        }
    });
    let output = tokio::spawn(async move {
        let mut dec = Utf8Stream::default();
        while let Some(chunk) = bytes_rx.recv().await {
            let text = dec.push(&chunk);
            if !text.is_empty() {
                emit(text);
            }
        }
        let rest = dec.finish();
        if !rest.is_empty() {
            emit(rest);
        }
    });

    let (exit_tx, exit) = oneshot::channel();
    std::thread::spawn(move || {
        let code = child.wait().ok().map(|s| s.exit_code() as i32);
        let _ = exit_tx.send(code);
    });

    Ok(PtyProc { pid, raw_handle, master: Arc::new(Mutex::new(Some(pair.master))), input, killer, exit, output: Some(output) })
}

impl PtyProc {
    /// Wait for the process to end; its exit code if it has one.
    pub async fn wait(&mut self) -> Option<i32> {
        (&mut self.exit).await.ok().flatten()
    }

    pub fn kill(&mut self) {
        let _ = self.killer.kill();
    }

    /// Type `data` into the terminal.
    pub fn write(&self, data: &str) {
        let _ = self.input.send(data.as_bytes().to_vec());
    }

    pub fn resize(&self, cols: u16, rows: u16) {
        if let Some(m) = self.master.lock().unwrap_or_else(|e| e.into_inner()).as_ref() {
            let _ = m.resize(PtySize { rows: rows.max(1), cols: cols.max(1), pixel_width: 0, pixel_height: 0 });
        }
    }

    /// After the process ended: let the last output through, then close the
    /// terminal.
    pub async fn drain(&mut self) {
        let Some(mut out) = self.output.take() else { return };
        if tokio::time::timeout(Duration::from_millis(1500), &mut out).await.is_err() {
            // Windows keeps the terminal open until it is closed here.
            let master = self.master.clone();
            let _ = tokio::task::spawn_blocking(move || drop(master.lock().unwrap_or_else(|e| e.into_inner()).take())).await;
            let _ = tokio::time::timeout(Duration::from_secs(3), out).await;
        }
        let master = self.master.clone();
        let _ = tokio::task::spawn_blocking(move || drop(master.lock().unwrap_or_else(|e| e.into_inner()).take())).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn utf8_split_across_reads_is_intact() {
        let text = "héllo → 世界 🦀";
        let bytes = text.as_bytes();
        // Every way of cutting the stream into two reads, and into single bytes.
        for cut in 0..=bytes.len() {
            let mut d = Utf8Stream::default();
            let got = d.push(&bytes[..cut]) + &d.push(&bytes[cut..]) + &d.finish();
            assert_eq!(got, text, "cut at {cut}");
        }
        let mut d = Utf8Stream::default();
        let got: String = bytes.iter().map(|b| d.push(&[*b])).collect::<String>() + &d.finish();
        assert_eq!(got, text);
    }

    #[test]
    fn invalid_bytes_become_replacement_characters() {
        let mut d = Utf8Stream::default();
        assert_eq!(d.push(b"a\xffb\xc3"), "a\u{FFFD}b");
        assert_eq!(d.finish(), "\u{FFFD}");
    }
}
