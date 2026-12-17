//! `weft attach <id>`: use a job's terminal from this one. Keystrokes go to
//! the job, its output comes back live, and the window size follows yours.
//! Press Ctrl-] and then d to leave the job running and detach.

use std::io::{IsTerminal, Write};
use std::time::Duration;

use anyhow::{Result, bail};
use crossterm::event::{Event, KeyCode, KeyEvent, KeyEventKind, KeyModifiers};
use crossterm::terminal;
use tokio::sync::mpsc;
use weft_proto::{LogChunk, Stream};

use crate::client::{Client, enc};

/// The size of this terminal, or a classic 80x24 when it has none.
pub fn local_size() -> (u16, u16) {
    terminal::size().ok().filter(|(c, r)| *c > 0 && *r > 0).unwrap_or((80, 24))
}

/// Puts the terminal back as it was, whatever way we leave.
struct RawMode;

impl RawMode {
    fn enter() -> Result<RawMode> {
        terminal::enable_raw_mode()?;
        Ok(RawMode)
    }
}

impl Drop for RawMode {
    fn drop(&mut self) {
        let _ = terminal::disable_raw_mode();
    }
}

/// What a keypress sends to the job, as a terminal would.
pub fn encode_key(k: &KeyEvent) -> Option<String> {
    let ctrl = k.modifiers.contains(KeyModifiers::CONTROL);
    let alt = k.modifiers.contains(KeyModifiers::ALT);
    let shift = k.modifiers.contains(KeyModifiers::SHIFT);
    let s = match k.code {
        KeyCode::Char(c) if ctrl => {
            let b = match c.to_ascii_lowercase() {
                'a'..='z' => c.to_ascii_lowercase() as u8 - b'a' + 1,
                '@' | ' ' | '2' => 0,
                '[' | '3' => 0x1b,
                '\\' | '4' => 0x1c,
                ']' | '5' => 0x1d,
                '^' | '6' => 0x1e,
                '_' | '7' | '/' => 0x1f,
                _ => return None,
            };
            (b as char).to_string()
        }
        KeyCode::Char(c) => c.to_string(),
        KeyCode::Enter => "\r".into(),
        KeyCode::Tab => "\t".into(),
        KeyCode::BackTab => "\x1b[Z".into(),
        KeyCode::Backspace => "\x7f".into(),
        KeyCode::Esc => "\x1b".into(),
        KeyCode::Up => "\x1b[A".into(),
        KeyCode::Down => "\x1b[B".into(),
        KeyCode::Right => "\x1b[C".into(),
        KeyCode::Left => "\x1b[D".into(),
        KeyCode::Home => "\x1b[H".into(),
        KeyCode::End => "\x1b[F".into(),
        KeyCode::PageUp => "\x1b[5~".into(),
        KeyCode::PageDown => "\x1b[6~".into(),
        KeyCode::Delete => "\x1b[3~".into(),
        KeyCode::Insert => "\x1b[2~".into(),
        KeyCode::F(n) => match n {
            1 => "\x1bOP".into(),
            2 => "\x1bOQ".into(),
            3 => "\x1bOR".into(),
            4 => "\x1bOS".into(),
            5 => "\x1b[15~".into(),
            6 => "\x1b[17~".into(),
            7 => "\x1b[18~".into(),
            8 => "\x1b[19~".into(),
            9 => "\x1b[20~".into(),
            10 => "\x1b[21~".into(),
            11 => "\x1b[23~".into(),
            12 => "\x1b[24~".into(),
            _ => return None,
        },
        _ => return None,
    };
    let _ = shift;
    Some(if alt { format!("\x1b{s}") } else { s })
}

/// What the keyboard thread tells the attach loop.
enum Key {
    Data(String),
    Detach,
}

/// Turns key events into data for the job. Ctrl-] then d detaches; Ctrl-]
/// then anything else sends both (Ctrl-] twice sends one).
#[derive(Default)]
struct Keys {
    armed: bool,
}

impl Keys {
    fn feed(&mut self, k: &KeyEvent) -> Option<Key> {
        let is_escape = k.code == KeyCode::Char(']') && k.modifiers.contains(KeyModifiers::CONTROL);
        if self.armed {
            self.armed = false;
            if k.code == KeyCode::Char('d') && k.modifiers.is_empty() {
                return Some(Key::Detach);
            }
            if is_escape {
                return Some(Key::Data("\x1d".into()));
            }
            return encode_key(k).map(|s| Key::Data(format!("\x1d{s}")));
        }
        if is_escape {
            self.armed = true;
            return None;
        }
        encode_key(k).map(Key::Data)
    }
}

/// Print a log chunk to a terminal in raw mode, where a bare line feed does
/// not return the cursor.
fn print_raw(chunk: &LogChunk) {
    match chunk.stream {
        Stream::Stdout | Stream::Stderr => {
            let mut out = std::io::stdout().lock();
            let _ = out.write_all(chunk.data.as_bytes());
            let _ = out.flush();
        }
        Stream::System => {
            let text = chunk.data.replace('\n', "\r\n");
            let mut out = std::io::stdout().lock();
            let _ = write!(out, "\x1b[2m[weft] {text}\x1b[0m");
            let _ = out.flush();
        }
    }
}

/// Attach to a job's terminal until it ends or you detach. Returns the exit
/// code to use.
pub async fn attach(c: &Client, id: &str) -> Result<i32> {
    let job = c.job(id).await?;
    let Some(size) = job.spec.pty else {
        bail!("job {id} has no terminal; it was not started with --pty (use `weft logs -f {id}` to watch it)");
    };
    let interactive = std::io::stdin().is_terminal() && std::io::stdout().is_terminal() && !job.state.is_terminal();
    if !interactive {
        // Piped or finished: show the output, nothing to type into.
        let job = c.follow(id, |ch| print_chunk_plain(ch)).await?;
        return Ok(crate::exit_code(&job));
    }

    let (cols, rows) = local_size();
    if (cols, rows) != (size.cols, size.rows) {
        let _ = resize(c, id, cols, rows).await;
    }
    eprintln!("weft: attached to job {id}; Ctrl-] then d detaches");
    let _raw = RawMode::enter()?;

    // Keyboard on its own thread: reading it blocks.
    let (key_tx, mut key_rx) = mpsc::unbounded_channel::<Key>();
    let (size_tx, mut size_rx) = mpsc::unbounded_channel::<(u16, u16)>();
    std::thread::spawn(move || {
        let mut keys = Keys::default();
        loop {
            match crossterm::event::read() {
                Ok(Event::Key(k)) if k.kind != KeyEventKind::Release => {
                    if let Some(msg) = keys.feed(&k) {
                        let detach = matches!(msg, Key::Detach);
                        if key_tx.send(msg).is_err() || detach {
                            break;
                        }
                    }
                }
                Ok(Event::Paste(text)) => {
                    if key_tx.send(Key::Data(text.replace('\n', "\r"))).is_err() {
                        break;
                    }
                }
                Ok(Event::Resize(c, r)) => {
                    let _ = size_tx.send((c, r));
                }
                Ok(_) => {}
                Err(_) => break,
            }
        }
    });

    // Input goes out in order, and what piled up while one request was in
    // flight goes together in the next.
    let (data_tx, mut data_rx) = mpsc::unbounded_channel::<String>();
    let sender = {
        let c = c.clone();
        let id = id.to_string();
        tokio::spawn(async move {
            while let Some(mut batch) = data_rx.recv().await {
                while let Ok(more) = data_rx.try_recv() {
                    batch.push_str(&more);
                }
                if send_input(&c, &id, &batch).await.is_err() {
                    // The job may have just ended; the output loop notices.
                    tokio::time::sleep(Duration::from_millis(200)).await;
                }
            }
        })
    };

    let follow = c.follow(id, print_raw);
    tokio::pin!(follow);
    let mut last_size = (cols, rows);
    let outcome = loop {
        tokio::select! {
            r = &mut follow => break Some(r?),
            k = key_rx.recv() => match k {
                Some(Key::Data(s)) => { let _ = data_tx.send(s); }
                Some(Key::Detach) | None => break None,
            },
            s = size_rx.recv() => {
                if let Some((cols, rows)) = s && (cols, rows) != last_size {
                    last_size = (cols, rows);
                    let _ = resize(c, id, cols, rows).await;
                }
            }
        }
    };
    sender.abort();
    drop(_raw);
    match outcome {
        Some(job) => {
            eprintln!("\nweft: job {id} {}", job.state.as_str());
            Ok(crate::exit_code(&job))
        }
        None => {
            eprintln!("\nweft: detached; the job keeps running (weft attach {id} to come back)");
            Ok(0)
        }
    }
}

fn print_chunk_plain(chunk: &LogChunk) {
    match chunk.stream {
        Stream::System => eprint!("\x1b[2m[weft] {}\x1b[0m", chunk.data),
        _ => {
            print!("{}", chunk.data);
            let _ = std::io::stdout().flush();
        }
    }
}

async fn send_input(c: &Client, id: &str, data: &str) -> Result<()> {
    let _: serde_json::Value = c.post(&format!("/api/jobs/{}/input", enc(id)), &serde_json::json!({ "data": data })).await?;
    Ok(())
}

async fn resize(c: &Client, id: &str, cols: u16, rows: u16) -> Result<()> {
    let _: serde_json::Value = c.post(&format!("/api/jobs/{}/resize", enc(id)), &serde_json::json!({ "cols": cols, "rows": rows })).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn key(code: KeyCode, m: KeyModifiers) -> KeyEvent {
        KeyEvent::new(code, m)
    }

    #[test]
    fn keys_become_what_a_terminal_sends() {
        assert_eq!(encode_key(&key(KeyCode::Char('a'), KeyModifiers::NONE)).as_deref(), Some("a"));
        assert_eq!(encode_key(&key(KeyCode::Char('c'), KeyModifiers::CONTROL)).as_deref(), Some("\x03"));
        assert_eq!(encode_key(&key(KeyCode::Enter, KeyModifiers::NONE)).as_deref(), Some("\r"));
        assert_eq!(encode_key(&key(KeyCode::Up, KeyModifiers::NONE)).as_deref(), Some("\x1b[A"));
        assert_eq!(encode_key(&key(KeyCode::Char('x'), KeyModifiers::ALT)).as_deref(), Some("\x1bx"));
        assert_eq!(encode_key(&key(KeyCode::Char('é'), KeyModifiers::NONE)).as_deref(), Some("é"));
    }

    #[test]
    fn ctrl_bracket_then_d_detaches() {
        let mut k = Keys::default();
        assert!(k.feed(&key(KeyCode::Char(']'), KeyModifiers::CONTROL)).is_none());
        assert!(matches!(k.feed(&key(KeyCode::Char('d'), KeyModifiers::NONE)), Some(Key::Detach)));
        // Anything else after Ctrl-] is passed through with it.
        assert!(k.feed(&key(KeyCode::Char(']'), KeyModifiers::CONTROL)).is_none());
        assert!(matches!(k.feed(&key(KeyCode::Char('x'), KeyModifiers::NONE)), Some(Key::Data(s)) if s == "\x1dx"));
        assert!(k.feed(&key(KeyCode::Char(']'), KeyModifiers::CONTROL)).is_none());
        assert!(matches!(k.feed(&key(KeyCode::Char(']'), KeyModifiers::CONTROL)), Some(Key::Data(s)) if s == "\x1d"));
    }
}
