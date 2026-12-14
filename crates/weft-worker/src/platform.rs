//! Platform backends: the few things that differ between Linux, macOS,
//! Windows and Android (Termux). Everything above this module is shared.

use std::path::{Path, PathBuf};

use weft_proto::Platform;

/// Running inside Termux on Android?
pub fn is_termux() -> bool {
    std::env::var("PREFIX").is_ok_and(|p| p.contains("com.termux")) || std::env::var_os("TERMUX_VERSION").is_some()
}

pub fn detect() -> Platform {
    if cfg!(target_os = "android") || is_termux() {
        Platform::Android
    } else if cfg!(target_os = "linux") {
        Platform::Linux
    } else if cfg!(target_os = "macos") {
        Platform::Macos
    } else if cfg!(windows) {
        Platform::Windows
    } else {
        Platform::Other
    }
}

/// Default memory to keep free for the device itself.
pub fn default_reserve_mb(platform: Platform, total_mb: u64) -> u64 {
    match platform {
        // Android kills background apps aggressively when memory runs low;
        // leave the foreground app, launcher and system services real room.
        Platform::Android => (total_mb / 3).max(1536),
        _ => (total_mb / 8).clamp(512, 4096),
    }
}

/// Find an executable on PATH (honouring PATHEXT on Windows, so npm's
/// `claude.cmd` shims are found).
pub fn which(name: &str) -> Option<PathBuf> {
    let path = std::env::var_os("PATH")?;
    let exts: Vec<String> = if cfg!(windows) {
        let pathext = std::env::var("PATHEXT").unwrap_or_else(|_| ".EXE;.CMD;.BAT;.COM".into());
        std::iter::once(String::new()).chain(pathext.split(';').filter(|e| !e.is_empty()).map(|e| e.to_ascii_lowercase())).collect()
    } else {
        vec![String::new()]
    };
    for dir in std::env::split_paths(&path) {
        for ext in &exts {
            let candidate = dir.join(format!("{name}{ext}"));
            if is_executable(&candidate) {
                return Some(candidate);
            }
        }
    }
    None
}

fn is_executable(p: &Path) -> bool {
    let Ok(meta) = std::fs::metadata(p) else { return false };
    if !meta.is_file() {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        meta.permissions().mode() & 0o111 != 0
    }
    #[cfg(not(unix))]
    {
        p.extension().is_some()
    }
}

/// Program and arguments that run `script` through the platform shell.
pub fn shell_command(script: &str) -> tokio::process::Command {
    #[cfg(windows)]
    {
        let mut c = tokio::process::Command::new("cmd");
        // raw_arg: hand the script to cmd untouched; /S strips the outer quotes.
        c.raw_arg(format!("/D /S /C \"{script}\""));
        c
    }
    #[cfg(not(windows))]
    {
        let mut c = tokio::process::Command::new("sh");
        c.arg("-c").arg(script);
        c
    }
}

/// Settings every spawned job gets: own process group (so the whole tree can
/// be killed), no console window on Windows.
pub fn prepare(cmd: &mut tokio::process::Command) {
    cmd.kill_on_drop(true);
    #[cfg(unix)]
    {
        cmd.process_group(0);
    }
    #[cfg(any(target_os = "linux", target_os = "android"))]
    unsafe {
        // If the worker dies (even SIGKILL), its jobs die with it instead of
        // running on unowned.
        cmd.pre_exec(|| {
            libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGKILL);
            Ok(())
        });
    }
    #[cfg(windows)]
    {
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
        cmd.creation_flags(CREATE_NO_WINDOW | CREATE_NEW_PROCESS_GROUP);
    }
}

/// Tie a spawned job to the worker's lifetime. On Windows every job joins one
/// kill-on-close Job Object, so if the worker process dies for any reason the
/// kernel ends all of its jobs' processes too.
pub fn adopt(child: &tokio::process::Child) {
    #[cfg(windows)]
    {
        if let (Some(job), Some(handle)) = (winjob::get(), child.raw_handle()) {
            unsafe {
                windows_sys::Win32::System::JobObjects::AssignProcessToJobObject(job, handle as _);
            }
        }
    }
    #[cfg(not(windows))]
    {
        let _ = child;
    }
}

#[cfg(windows)]
mod winjob {
    use std::sync::OnceLock;

    use windows_sys::Win32::Foundation::HANDLE;
    use windows_sys::Win32::System::JobObjects::{
        CreateJobObjectW, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
        JobObjectExtendedLimitInformation, SetInformationJobObject,
    };

    struct Job(HANDLE);
    unsafe impl Send for Job {}
    unsafe impl Sync for Job {}

    static JOB: OnceLock<Option<Job>> = OnceLock::new();

    pub fn get() -> Option<HANDLE> {
        JOB.get_or_init(|| unsafe {
            let h = CreateJobObjectW(std::ptr::null(), std::ptr::null());
            if h.is_null() {
                return None;
            }
            let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
            info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            let ok = SetInformationJobObject(
                h,
                JobObjectExtendedLimitInformation,
                &info as *const _ as *const _,
                std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            );
            (ok != 0).then_some(Job(h))
        })
        .as_ref()
        .map(|j| j.0)
    }
}

/// Kill a job's whole process tree.
pub async fn kill_tree(pid: u32) {
    #[cfg(unix)]
    unsafe {
        // The job leads its own process group (see `prepare`).
        libc::kill(-(pid as i32), libc::SIGKILL);
        libc::kill(pid as i32, libc::SIGKILL);
    }
    #[cfg(windows)]
    {
        let mut c = tokio::process::Command::new("taskkill");
        c.args(["/PID", &pid.to_string(), "/T", "/F"]);
        c.stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
        prepare(&mut c);
        let _ = c.status().await;
    }
}

/// Keep the CPU awake while the worker runs (Android only): Termux holds a
/// foreground service with a notification; the wake lock stops Doze from
/// suspending it between jobs.
pub fn acquire_wake_lock() {
    if is_termux() && which("termux-wake-lock").is_some() {
        let _ = std::process::Command::new("termux-wake-lock").status();
    }
}

pub fn release_wake_lock() {
    if is_termux() && which("termux-wake-unlock").is_some() {
        let _ = std::process::Command::new("termux-wake-unlock").status();
    }
}

/// Show the worker's state in the Android notification shade.
pub fn notify_status(running: usize) {
    if !is_termux() || which("termux-notification").is_none() {
        return;
    }
    let text = match running {
        0 => "Idle, ready for work".to_string(),
        1 => "Running 1 job".to_string(),
        n => format!("Running {n} jobs"),
    };
    let _ = std::process::Command::new("termux-notification")
        .args(["--id", "weft-worker", "--ongoing", "--alert-once", "--title", "Weft worker", "--content", &text])
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reserves_more_on_phones() {
        assert_eq!(default_reserve_mb(Platform::Android, 8192), 2730);
        assert_eq!(default_reserve_mb(Platform::Android, 3000), 1536);
        assert_eq!(default_reserve_mb(Platform::Linux, 16384), 2048);
        assert_eq!(default_reserve_mb(Platform::Linux, 2048), 512);
    }

    #[test]
    fn finds_a_shell() {
        let sh = if cfg!(windows) { "cmd" } else { "sh" };
        assert!(which(sh).is_some());
        assert!(which("definitely-not-a-real-binary-weft").is_none());
    }
}
