//! Platform backends: the few things that differ between Linux, macOS,
//! Windows and Android (Termux). Everything above this module is shared.

use std::path::{Path, PathBuf};

use mito_proto::Platform;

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
        // Android kills background apps aggressively when memory runs low, so a
        // phone keeps at least 768 MB. This comes off what is *free*, which
        // already leaves out the apps in use: keeping a third of the phone here
        // left nothing for jobs on a phone in everyday use.
        Platform::Android => (total_mb / 8).clamp(768, 1536),
        _ => (total_mb / 8).clamp(512, 4096),
    }
}

/// What an npm `.cmd` shim runs: `node <script>` or a bundled `.exe`, so it
/// can be started directly. Batch files can't take arguments with line
/// breaks (an agent's prompt usually has some), and Windows refuses to try.
pub fn npm_shim(shim: &Path) -> Option<(PathBuf, Vec<std::ffi::OsString>)> {
    let ext = shim.extension()?.to_str()?.to_ascii_lowercase();
    if ext != "cmd" && ext != "bat" {
        return None;
    }
    let text = std::fs::read_to_string(shim).ok().filter(|t| t.len() < 16_384)?;
    let dir = shim.parent()?;
    // The last quoted "%dp0%\…" path is what the shim hands its arguments to.
    let rel = text.rsplit("\"%dp0%\\").next().filter(|_| text.contains("\"%dp0%\\"))?.split('"').next()?;
    let target = rel.split('\\').fold(dir.to_path_buf(), |p, part| p.join(part));
    if !target.is_file() {
        return None;
    }
    match target.extension().and_then(|e| e.to_str()).map(str::to_ascii_lowercase).as_deref() {
        Some("js" | "mjs" | "cjs") => {
            let local = dir.join("node.exe");
            let node = if local.is_file() { local } else { which("node")? };
            Some((node, vec![target.into_os_string()]))
        }
        Some("exe") => Some((target, Vec::new())),
        _ => None,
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
///
/// On Windows a one-line script goes straight to `cmd /C` as before. `cmd /C`
/// runs only the first line of a multi-line string, so a script with line
/// breaks is written to a `.cmd` file under the temp dir and run with
/// `call`. Semantic differences of a batch file: `%1`..`%9` and `%~x` are
/// batch parameters (not literal), an unset `%VAR%` expands to nothing
/// instead of staying literal, and a literal percent sign must be written
/// `%%`. `^` and `&`/`|` behave as on the command line. The script file is
/// removed by a sweep of files older than an hour (the caller does not hold
/// a guard we could hang cleanup on).
pub fn shell_command(script: &str) -> tokio::process::Command {
    #[cfg(windows)]
    {
        let mut c = tokio::process::Command::new("cmd");
        if script_needs_file(script) {
            match write_script_file(script) {
                Ok(path) => {
                    c.raw_arg(format!("/D /C call \"{}\"", path.display()));
                    return c;
                }
                Err(e) => tracing::warn!("could not write the script file, running only its first line: {e}"),
            }
        }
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

/// [`shell_command`] for a job in a pseudo-terminal, which takes the program
/// and plain arguments (it cannot pass a Windows command line through raw).
/// On Windows the script always goes in a batch file.
pub fn shell_command_plain(script: &str) -> tokio::process::Command {
    #[cfg(windows)]
    {
        let mut c = tokio::process::Command::new("cmd");
        match write_script_file(script) {
            Ok(path) => {
                c.args(["/D", "/C", "call"]).arg(path);
            }
            Err(e) => {
                tracing::warn!("could not write the script file, running only its first line: {e}");
                c.args(["/D", "/C", script]);
            }
        }
        c
    }
    #[cfg(not(windows))]
    shell_command(script)
}

/// Does `cmd /C` need a batch file for this script (more than one line)?
#[cfg_attr(not(windows), allow(dead_code))]
fn script_needs_file(script: &str) -> bool {
    script.trim_end_matches(['\r', '\n']).contains(['\r', '\n'])
}

/// The text of the `.cmd` file for a multi-line script: echo off (a batch
/// file echoes by default, `/C` does not), UTF-8 code page, CRLF line ends.
#[cfg_attr(not(windows), allow(dead_code))]
fn batch_file_contents(script: &str) -> String {
    let mut out = String::from("@echo off\r\n@chcp 65001 >nul\r\n");
    for line in script.replace("\r\n", "\n").replace('\r', "\n").trim_end_matches('\n').split('\n') {
        out.push_str(line);
        out.push_str("\r\n");
    }
    out
}

#[cfg(windows)]
fn write_script_file(script: &str) -> std::io::Result<PathBuf> {
    let dir = std::env::temp_dir().join("mito-scripts");
    std::fs::create_dir_all(&dir)?;
    // Best-effort sweep of scripts left by earlier jobs.
    if let Ok(rd) = std::fs::read_dir(&dir) {
        for e in rd.flatten() {
            let old = e.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).is_some_and(|a| a > std::time::Duration::from_secs(3600));
            if old {
                let _ = std::fs::remove_file(e.path());
            }
        }
    }
    let path = dir.join(format!("job-{}.cmd", uuid::Uuid::new_v4().simple()));
    std::fs::write(&path, batch_file_contents(script))?;
    Ok(path)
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
        cmd.creation_flags(CREATE_NO_WINDOW | CREATE_NEW_PROCESS_GROUP);
    }
}

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;
#[cfg(windows)]
const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
#[cfg(windows)]
const CREATE_SUSPENDED: u32 = 0x0000_0004;

/// [`prepare`] for the job's main process, to be followed by [`adopt`]. On
/// Windows the process starts suspended and `adopt` resumes it once it is in
/// its Job Objects, so no grandchild can be spawned outside them. Never use
/// this for a command that is not passed to `adopt`: it would stay suspended.
pub fn prepare_job(cmd: &mut tokio::process::Command) {
    prepare(cmd);
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW | CREATE_NEW_PROCESS_GROUP | CREATE_SUSPENDED);
}

/// The hard memory cap the kernel enforces for a job whose nominal limit is
/// `limit_mb`. The worker's once-a-second sampler stops a job at its nominal
/// limit (by resident memory); the kernel cap sits above it and catches
/// spikes faster than the sampler can see them.
///
/// On Windows the cap is a job *commit* limit, which counts reserved address
/// space (JVM, Go, .NET reserve far more than they touch), so it gets much
/// more headroom than the Linux RSS-based cgroup limit.
pub fn kernel_cap_mb(limit_mb: u64) -> u64 {
    static RAM_MB: std::sync::OnceLock<u64> = std::sync::OnceLock::new();
    let ram = *RAM_MB.get_or_init(|| {
        match sysinfo::System::new() {
            Ok(mut sys) => {
                sys.refresh_memory();
                sys.total_memory() / (1024 * 1024)
            }
            Err(_) => 0,
        }
    });
    cap_for(limit_mb, ram, cfg!(windows))
}

/// Pure form of [`kernel_cap_mb`]: no overflow for absurd limits, never below
/// the limit itself, and not above physical RAM (`ram_mb` 0 = unknown).
fn cap_for(limit_mb: u64, ram_mb: u64, windows: bool) -> u64 {
    let raw = if windows {
        limit_mb.saturating_mul(2).max(limit_mb.saturating_add(1024))
    } else {
        limit_mb.saturating_add((limit_mb / 4).max(128))
    };
    if ram_mb == 0 { raw } else { raw.min(ram_mb.max(limit_mb)) }
}

/// A job's hold on its processes, from spawn until it is reported finished.
///
/// On Windows each job gets its own kill-on-close Job Object, nested inside
/// the worker's one: the kernel caps its memory (when the job has a limit),
/// and ending the job ends every process it started. On Linux the job leads
/// its own process group, optionally inside a systemd scope with `MemoryMax`.
pub struct JobGuard {
    pid: u32,
    cap_mb: Option<u64>,
    /// Running inside a cgroup-limited systemd scope (Linux).
    scoped: bool,
    /// The scope's cgroup directory, once found (Linux).
    #[cfg_attr(not(target_os = "linux"), allow(dead_code))]
    cgroup: std::sync::Mutex<Option<PathBuf>>,
    /// Highest `oom_kill` count seen in the cgroup: the scope vanishes when
    /// its last process dies, so it has to be remembered while it exists.
    oom_seen: std::sync::atomic::AtomicU64,
    #[cfg(windows)]
    job: Option<winjob::Owned>,
}

impl JobGuard {
    /// Did the job die because it hit its kernel memory cap?
    pub fn hit_kernel_limit(&self, exit_code: Option<i32>, peak_rss_mb: u64) -> bool {
        let Some(cap) = self.cap_mb else { return false };
        #[cfg(windows)]
        if let Some(job) = &self.job {
            let _ = peak_rss_mb;
            // A job that exited 0 finished its work; only a non-zero or
            // abnormal exit can have been the commit limit's doing.
            return exit_code != Some(0) && job.peak_commit_mb() + 4 >= cap;
        }
        // The cgroup OOM killer kills one process, usually a child of `sh`,
        // so the job itself may exit 137 rather than die by signal. The
        // cgroup's own `oom_kill` counter is authoritative; failing that, a
        // SIGKILL-ish exit with the last sample close to the cap, or with no
        // sample at all: a spike can be killed before the first one, and
        // before the scope's counter was ever read.
        self.scoped && (self.oom_kills() > 0 || killed_near_cap(exit_code, peak_rss_mb, cap))
    }

    /// Has the kernel already refused the job memory at its cap? (Windows
    /// can tell while the process is still alive; Linux only after the OOM
    /// killer has acted.)
    pub fn kernel_refused(&self) -> bool {
        #[cfg(windows)]
        if let (Some(job), Some(cap)) = (&self.job, self.cap_mb) {
            return job.peak_commit_mb() + 4 >= cap;
        }
        self.oom_kills() > 0
    }

    /// How many processes the cgroup OOM killer has killed in this job's
    /// scope (0 when there is no scope). Call it while the job runs (e.g.
    /// with each memory sample) so the count is remembered after the scope
    /// is gone.
    pub fn oom_kills(&self) -> u64 {
        use std::sync::atomic::Ordering::Relaxed;
        #[cfg(target_os = "linux")]
        if let Some(dir) = self.cgroup_dir()
            && let Ok(text) = std::fs::read_to_string(dir.join("memory.events"))
        {
            self.oom_seen.fetch_max(parse_oom_kill(&text), Relaxed);
        }
        self.oom_seen.load(Relaxed)
    }

    /// Pids of every process in the job's cgroup, including daemons that
    /// `setsid`/double-forked out of the process tree and group. Empty when
    /// there is no cgroup (then only the parent-pid tree and process group
    /// are known, and such daemons escape accounting, pause and kill).
    pub fn member_pids(&self) -> Vec<u32> {
        #[cfg(target_os = "linux")]
        if let Some(dir) = self.cgroup_dir() {
            self.oom_kills();
            if let Ok(text) = std::fs::read_to_string(dir.join("cgroup.procs")) {
                return text.lines().filter_map(|l| l.trim().parse().ok()).collect();
            }
        }
        Vec::new()
    }

    /// The scope's cgroup v2 directory. `systemd-run --scope` moves itself
    /// into the scope just before exec, so right after spawn the child may
    /// still be in the worker's cgroup: only a different cgroup counts.
    #[cfg(target_os = "linux")]
    fn cgroup_dir(&self) -> Option<PathBuf> {
        if !self.scoped || self.pid == 0 {
            return None;
        }
        let mut cached = self.cgroup.lock().ok()?;
        if cached.is_none() {
            let mine = std::fs::read_to_string("/proc/self/cgroup").ok().and_then(|t| parse_cgroup_v2(&t));
            let theirs = std::fs::read_to_string(format!("/proc/{}/cgroup", self.pid)).ok().and_then(|t| parse_cgroup_v2(&t));
            if let Some(c) = theirs.filter(|c| Some(c) != mine.as_ref() && c.ends_with(".scope")) {
                *cached = Some(Path::new("/sys/fs/cgroup").join(c.trim_start_matches('/')));
            }
        }
        cached.clone()
    }

    /// Freeze (or thaw) every process of the job: SIGSTOP/SIGCONT to its
    /// process group (and, in a cgroup, to each member, which also reaches
    /// daemons that left the group) on Linux, macOS and Android; on Windows
    /// every thread of every process in its Job Object is suspended (or
    /// resumed). Without a cgroup a `setsid` daemon is not paused.
    pub fn set_frozen(&self, frozen: bool) -> bool {
        if self.pid == 0 {
            return false;
        }
        #[cfg(unix)]
        unsafe {
            let sig = if frozen { libc::SIGSTOP } else { libc::SIGCONT };
            let mut ok = libc::kill(-(self.pid as i32), sig) == 0 || libc::kill(self.pid as i32, sig) == 0;
            for m in self.member_pids() {
                ok |= libc::kill(m as i32, sig) == 0;
            }
            ok
        }
        #[cfg(windows)]
        {
            let pids = match &self.job {
                Some(job) => job.pids(),
                None => vec![self.pid],
            };
            winjob::freeze(&pids, frozen)
        }
        #[cfg(not(any(unix, windows)))]
        {
            let _ = frozen;
            false
        }
    }

    /// End every process the job started that is still running (a job's
    /// background processes do not outlive it). Call it AFTER the main
    /// process has been reaped (as `exec` does): it then refuses to signal
    /// the process group if the leader's pid exists again, because that pid
    /// was reused by an unrelated process and the group is no longer ours (a
    /// pgid cannot be reused while any member of the group is alive, so if
    /// the pid is free any group members are ours). A tiny race remains
    /// between that check and the kill; the only fully safe order is
    /// [`JobGuard::end_unreaped`] before reaping.
    pub fn end(&self) {
        #[cfg(windows)]
        if let Some(job) = &self.job {
            job.terminate();
        }
        #[cfg(unix)]
        self.end_unix(true);
        let _ = self.pid;
    }

    /// Like [`JobGuard::end`] for use while the main process has not been
    /// reaped yet (a zombie still owns its pid, so the group is certainly
    /// ours): kills the group unconditionally.
    pub fn end_unreaped(&self) {
        #[cfg(windows)]
        if let Some(job) = &self.job {
            job.terminate();
        }
        #[cfg(unix)]
        self.end_unix(false);
    }

    #[cfg(unix)]
    fn end_unix(&self, reaped: bool) {
        if self.pid == 0 {
            return;
        }
        // The cgroup first: it holds daemons that left the process group.
        #[cfg(target_os = "linux")]
        if let Some(dir) = self.cgroup_dir() {
            // cgroup.kill (Linux 5.14+) kills the whole subtree atomically.
            if std::fs::write(dir.join("cgroup.kill"), "1").is_err() {
                for m in self.member_pids() {
                    unsafe {
                        libc::kill(m as i32, libc::SIGKILL);
                    }
                }
            }
        }
        unsafe {
            if reaped && pid_exists(self.pid) {
                return;
            }
            libc::kill(-(self.pid as i32), libc::SIGKILL);
        }
    }
}

/// Does a process with this pid exist (zombies included)?
#[cfg(unix)]
fn pid_exists(pid: u32) -> bool {
    unsafe { libc::kill(pid as i32, 0) == 0 || std::io::Error::last_os_error().raw_os_error() == Some(libc::EPERM) }
}

/// Does a job's death look like the cgroup OOM killer's work? It was killed
/// (SIGKILL, or 137 from `sh`) and its last sample was near the cap, or it
/// died before the first sample (`peak_rss_mb` 0).
fn killed_near_cap(exit_code: Option<i32>, peak_rss_mb: u64, cap_mb: u64) -> bool {
    matches!(exit_code, None | Some(137)) && (peak_rss_mb == 0 || peak_rss_mb.saturating_mul(10) >= cap_mb.saturating_mul(7))
}

/// `oom_kill` from a cgroup v2 `memory.events`.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn parse_oom_kill(text: &str) -> u64 {
    text.lines().find_map(|l| l.strip_prefix("oom_kill ")).and_then(|n| n.trim().parse().ok()).unwrap_or(0)
}

/// The cgroup v2 path (`0::/a/b.scope`) out of `/proc/<pid>/cgroup`.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn parse_cgroup_v2(text: &str) -> Option<String> {
    text.lines().find_map(|l| l.strip_prefix("0::")).map(|p| p.trim().to_string()).filter(|p| p.starts_with('/'))
}

/// Tie a spawned job to the worker's lifetime and give it its own kernel
/// container. On Windows every job joins the worker's kill-on-close Job
/// Object, so if the worker dies for any reason the kernel ends all of its
/// jobs' processes too (Linux and Android get the same from `PDEATHSIG`).
pub fn adopt(child: &tokio::process::Child, cap_mb: Option<u64>, scoped: bool) -> JobGuard {
    #[cfg(windows)]
    let handle = child.raw_handle().map(|h| h as usize);
    #[cfg(not(windows))]
    let handle = None;
    adopt_process(child.id().unwrap_or(0), handle, cap_mb, scoped)
}

/// [`adopt`] for a process that is not a tokio child (one in a pseudo-terminal):
/// its pid and, on Windows, its process handle. Such a process is not started
/// suspended, so it is adopted a moment after it begins.
pub fn adopt_process(pid: u32, handle: Option<usize>, cap_mb: Option<u64>, scoped: bool) -> JobGuard {
    #[cfg(windows)]
    {
        let mut job = None;
        if let Some(handle) = handle {
            unsafe {
                if let Some(worker_job) = winjob::get() {
                    windows_sys::Win32::System::JobObjects::AssignProcessToJobObject(worker_job, handle as _);
                }
                // Nested inside the worker's job (Windows 8+).
                job = winjob::Owned::new(cap_mb).filter(|j| j.assign(handle as _));
            }
        }
        // A process made with `prepare_job` starts suspended so it could not
        // spawn anything before this point; let it run now. For a process
        // that was not suspended ResumeThread changes nothing.
        if pid != 0 {
            winjob::freeze(&[pid], false);
        }
        JobGuard { pid, cap_mb: if job.is_some() { cap_mb } else { None }, scoped, cgroup: Default::default(), oom_seen: Default::default(), job }
    }
    #[cfg(not(windows))]
    {
        let _ = handle;
        JobGuard { pid, cap_mb: if scoped { cap_mb } else { None }, scoped, cgroup: Default::default(), oom_seen: Default::default() }
    }
}

/// Cap the memory of all of Mitochondria's jobs together, in the kernel (Windows).
/// Elsewhere the worker enforces the share by sampling.
pub fn set_total_memory_cap(cap_mb: Option<u64>) {
    #[cfg(windows)]
    winjob::set_worker_cap(cap_mb);
    #[cfg(not(windows))]
    let _ = cap_mb;
}

/// Run `cmd` inside a systemd user scope with a cgroup memory limit, when
/// this is a Linux desktop with a systemd user session. Returns the command
/// to run and whether it was wrapped.
pub fn memory_scope(cmd: tokio::process::Command, cap_mb: u64) -> (tokio::process::Command, bool) {
    #[cfg(target_os = "linux")]
    {
        if !is_termux() && systemd_scopes_available() {
            let std = cmd.as_std();
            let args = scope_args(cap_mb, std.get_program(), std.get_args());
            let mut wrapped = tokio::process::Command::new("systemd-run");
            wrapped.args(args);
            return (wrapped, true);
        }
    }
    let _ = cap_mb;
    (cmd, false)
}

/// `systemd-run` arguments that run a program in a memory-limited scope. The
/// scope execs the program in place, so it stays the worker's child with the
/// same pid and process group.
pub fn scope_args<'a>(
    cap_mb: u64,
    program: &'a std::ffi::OsStr,
    args: impl Iterator<Item = &'a std::ffi::OsStr>,
) -> Vec<std::ffi::OsString> {
    let mut v: Vec<std::ffi::OsString> = ["--user", "--scope", "--quiet", "--collect", "-p"].iter().map(Into::into).collect();
    v.push(format!("MemoryMax={cap_mb}M").into());
    v.push("-p".into());
    v.push("MemorySwapMax=0".into());
    v.push("--".into());
    v.push(program.to_os_string());
    v.extend(args.map(|a| a.to_os_string()));
    v
}

#[cfg(target_os = "linux")]
fn systemd_scopes_available() -> bool {
    static OK: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *OK.get_or_init(|| {
        which("systemd-run").is_some()
            && std::process::Command::new("systemd-run")
                .args(["--user", "--scope", "--quiet", "--collect", "-p", "MemoryMax=64M", "--", "true"])
                .stdout(std::process::Stdio::null())
                .stderr(std::process::Stdio::null())
                .status()
                .is_ok_and(|s| s.success())
    })
}

#[cfg(windows)]
mod winjob {
    use std::sync::OnceLock;

    use windows_sys::Win32::Foundation::{CloseHandle, HANDLE, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, TH32CS_SNAPTHREAD, THREADENTRY32, Thread32First, Thread32Next,
    };
    use windows_sys::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JOB_OBJECT_LIMIT_JOB_MEMORY, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
        JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JobObjectBasicProcessIdList, JobObjectExtendedLimitInformation,
        QueryInformationJobObject, SetInformationJobObject, TerminateJobObject,
    };
    use windows_sys::Win32::System::Threading::{OpenThread, ResumeThread, SuspendThread, THREAD_SUSPEND_RESUME};

    /// Suspend or resume every thread of these processes.
    pub fn freeze(pids: &[u32], frozen: bool) -> bool {
        unsafe {
            let snap = CreateToolhelp32Snapshot(TH32CS_SNAPTHREAD, 0);
            if snap == INVALID_HANDLE_VALUE {
                return false;
            }
            let mut te: THREADENTRY32 = std::mem::zeroed();
            te.dwSize = std::mem::size_of::<THREADENTRY32>() as u32;
            let mut touched = 0;
            if Thread32First(snap, &mut te) != 0 {
                loop {
                    if pids.contains(&te.th32OwnerProcessID) {
                        let h = OpenThread(THREAD_SUSPEND_RESUME, 0, te.th32ThreadID);
                        if !h.is_null() {
                            if frozen {
                                SuspendThread(h);
                            } else {
                                ResumeThread(h);
                            }
                            CloseHandle(h);
                            touched += 1;
                        }
                    }
                    if Thread32Next(snap, &mut te) == 0 {
                        break;
                    }
                }
            }
            CloseHandle(snap);
            touched > 0
        }
    }

    const MB: usize = 1024 * 1024;

    struct Job(HANDLE);
    unsafe impl Send for Job {}
    unsafe impl Sync for Job {}

    static JOB: OnceLock<Option<Job>> = OnceLock::new();

    unsafe fn set_limits(h: HANDLE, cap_mb: Option<u64>) -> bool {
        unsafe {
            let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
            info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            if let Some(cap) = cap_mb {
                info.BasicLimitInformation.LimitFlags |= JOB_OBJECT_LIMIT_JOB_MEMORY;
                info.JobMemoryLimit = (cap as u128 * MB as u128).min(usize::MAX as u128) as usize;
            }
            SetInformationJobObject(
                h,
                JobObjectExtendedLimitInformation,
                &info as *const _ as *const _,
                std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            ) != 0
        }
    }

    /// The worker's own job: every job process is in it.
    pub fn get() -> Option<HANDLE> {
        JOB.get_or_init(|| unsafe {
            let h = CreateJobObjectW(std::ptr::null(), std::ptr::null());
            if h.is_null() {
                return None;
            }
            set_limits(h, None).then_some(Job(h))
        })
        .as_ref()
        .map(|j| j.0)
    }

    pub fn set_worker_cap(cap_mb: Option<u64>) {
        if let Some(h) = get() {
            unsafe {
                set_limits(h, cap_mb);
            }
        }
    }

    /// One job's own Job Object; closing it ends the job's processes.
    pub struct Owned(HANDLE);
    unsafe impl Send for Owned {}
    unsafe impl Sync for Owned {}

    impl Owned {
        pub fn new(cap_mb: Option<u64>) -> Option<Owned> {
            unsafe {
                let h = CreateJobObjectW(std::ptr::null(), std::ptr::null());
                if h.is_null() {
                    return None;
                }
                let job = Owned(h);
                set_limits(h, cap_mb).then_some(job)
            }
        }

        pub fn assign(&self, process: HANDLE) -> bool {
            unsafe { AssignProcessToJobObject(self.0, process) != 0 }
        }

        pub fn peak_commit_mb(&self) -> u64 {
            unsafe {
                let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
                let ok = QueryInformationJobObject(
                    self.0,
                    JobObjectExtendedLimitInformation,
                    &mut info as *mut _ as *mut _,
                    std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
                    std::ptr::null_mut(),
                );
                if ok == 0 { 0 } else { (info.PeakJobMemoryUsed / MB) as u64 }
            }
        }

        /// Every process currently in this job.
        pub fn pids(&self) -> Vec<u32> {
            // JOBOBJECT_BASIC_PROCESS_ID_LIST: two u32 counts, then the ids.
            let mut buf = vec![0usize; 1 + 4096];
            unsafe {
                let ok = QueryInformationJobObject(
                    self.0,
                    JobObjectBasicProcessIdList,
                    buf.as_mut_ptr() as *mut _,
                    (buf.len() * std::mem::size_of::<usize>()) as u32,
                    std::ptr::null_mut(),
                );
                if ok == 0 {
                    return vec![];
                }
                let counts = buf.as_ptr() as *const u32;
                let n = *counts.add(1) as usize;
                let ids = (buf.as_ptr() as *const u8).add(8) as *const usize;
                std::slice::from_raw_parts(ids, n.min(4096)).iter().map(|&p| p as u32).collect()
            }
        }

        pub fn terminate(&self) {
            unsafe {
                TerminateJobObject(self.0, 1);
            }
        }
    }

    impl Drop for Owned {
        fn drop(&mut self) {
            unsafe {
                CloseHandle(self.0);
            }
        }
    }
}

/// Kill a job's whole process tree.
pub async fn kill_tree(pid: u32) {
    #[cfg(unix)]
    unsafe {
        // The job leads its own process group (see `prepare`). Callers run
        // this before reaping the child, so the pgid is still ours. Daemons
        // that left the group are only reached through `JobGuard::end`'s
        // cgroup kill.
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
        .args(["--id", "mito-worker", "--ongoing", "--alert-once", "--title", "Mitochondria worker", "--content", &text])
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn npm_shims_resolve_to_what_they_run() {
        let dir = std::env::temp_dir().join(format!("mito-shim-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("node_modules/@openai/codex/bin")).unwrap();
        std::fs::create_dir_all(dir.join("node_modules/@opencode/cli/bin")).unwrap();
        std::fs::write(dir.join("node_modules/@openai/codex/bin/codex.js"), "").unwrap();
        std::fs::write(dir.join("node_modules/@opencode/cli/bin/opencode.exe"), "").unwrap();
        std::fs::write(dir.join("node.exe"), "").unwrap();
        let codex = dir.join("codex.cmd");
        std::fs::write(&codex, "@ECHO off\r\nIF EXIST \"%dp0%\\node.exe\" (\r\n  SET \"_prog=%dp0%\\node.exe\"\r\n)\r\nendLocal & \"%_prog%\"  \"%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js\" %*\r\n").unwrap();
        let (prog, pre) = npm_shim(&codex).unwrap();
        assert_eq!(prog, dir.join("node.exe"));
        assert_eq!(PathBuf::from(&pre[0]), dir.join("node_modules/@openai/codex/bin/codex.js"));
        let opencode = dir.join("opencode.cmd");
        std::fs::write(&opencode, "CALL :find_dp0\r\n\"%dp0%\\node_modules\\@opencode\\cli\\bin\\opencode.exe\"   %*\r\n").unwrap();
        let (prog, pre) = npm_shim(&opencode).unwrap();
        assert_eq!(prog, dir.join("node_modules/@opencode/cli/bin/opencode.exe"));
        assert!(pre.is_empty());
        // Not a shim, or pointing nowhere: run it as it is.
        std::fs::write(dir.join("other.cmd"), "echo hi %*\r\n").unwrap();
        assert!(npm_shim(&dir.join("other.cmd")).is_none());
        assert!(npm_shim(&dir.join("node.exe")).is_none());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn reserves_more_on_phones() {
        // CPH2737: 7.3 GB with 2.7 GB free. A third of it kept back left 270 MB
        // for jobs, so installing an agent (512 MB) waited forever.
        assert!(2761 - default_reserve_mb(Platform::Android, 7474) >= 1024);
        assert_eq!(default_reserve_mb(Platform::Android, 8192), 1024);
        assert_eq!(default_reserve_mb(Platform::Android, 3000), 768);
        assert_eq!(default_reserve_mb(Platform::Android, 16384), 1536);
        assert_eq!(default_reserve_mb(Platform::Linux, 16384), 2048);
        assert_eq!(default_reserve_mb(Platform::Linux, 2048), 512);
    }

    #[test]
    fn scope_wraps_the_program_unchanged() {
        use std::ffi::OsStr;
        let a = scope_args(1280, OsStr::new("node"), [OsStr::new("app.js"), OsStr::new("--x")].into_iter());
        let s: Vec<String> = a.iter().map(|x| x.to_string_lossy().into_owned()).collect();
        assert_eq!(
            s.join(" "),
            "--user --scope --quiet --collect -p MemoryMax=1280M -p MemorySwapMax=0 -- node app.js --x"
        );
    }

    #[test]
    fn caps_have_headroom_and_never_overflow() {
        let big = 1 << 40;
        assert_eq!(cap_for(400, big, false), 528);
        assert_eq!(cap_for(4000, big, false), 5000);
        assert_eq!(cap_for(150, big, true), 1174);
        assert_eq!(cap_for(4000, big, true), 8000);
        // Clamped to physical RAM, but never under the limit itself.
        assert_eq!(cap_for(10_000, 16_000, true), 16_000);
        assert_eq!(cap_for(20_000, 16_000, false), 20_000);
        assert_eq!(cap_for(u64::MAX, 16_000, true), u64::MAX);
        assert_eq!(cap_for(u64::MAX / 2 + 5, 0, true), u64::MAX);
        assert!(kernel_cap_mb(500) >= 500);
    }

    #[test]
    fn a_kill_counts_as_the_cap_only_near_it_or_before_any_sample() {
        assert!(killed_near_cap(None, 0, 278));
        assert!(killed_near_cap(Some(137), 250, 278));
        assert!(!killed_near_cap(None, 20, 278));
        assert!(!killed_near_cap(Some(1), 0, 278));
        assert!(!killed_near_cap(Some(0), 278, 278));
    }

    #[test]
    fn cgroup_text_parses() {
        assert_eq!(parse_oom_kill("low 0\nhigh 0\nmax 3\noom 2\noom_kill 1\noom_group_kill 0\n"), 1);
        assert_eq!(parse_oom_kill("oom 0\n"), 0);
        assert_eq!(
            parse_cgroup_v2("0::/user.slice/user-1000.slice/user@1000.service/app.slice/run-r1.scope\n").as_deref(),
            Some("/user.slice/user-1000.slice/user@1000.service/app.slice/run-r1.scope")
        );
        assert_eq!(parse_cgroup_v2("12:memory:/x\n"), None);
    }

    #[test]
    fn multi_line_scripts_become_batch_files() {
        assert!(!script_needs_file("echo hi"));
        assert!(!script_needs_file("echo hi\n"));
        assert!(!script_needs_file("echo hi\r\n"));
        assert!(script_needs_file("echo a\necho b"));
        assert!(script_needs_file("echo a\r\necho b\r\n"));
        let b = batch_file_contents("echo a\necho b %X%\n");
        assert_eq!(b, "@echo off\r\n@chcp 65001 >nul\r\necho a\r\necho b %X%\r\n");
        assert_eq!(batch_file_contents("a\r\nb"), "@echo off\r\n@chcp 65001 >nul\r\na\r\nb\r\n");
    }

    #[tokio::test]
    async fn a_multi_line_script_runs_every_line() {
        let mut c = shell_command("echo one\necho two");
        let out = c.output().await.unwrap();
        let text = String::from_utf8_lossy(&out.stdout).replace('\r', "");
        assert!(text.contains("one") && text.contains("two"), "{text}");
        let mut c = shell_command("echo one\nexit 3");
        assert_eq!(c.output().await.unwrap().status.code(), Some(3));
    }

    #[test]
    fn finds_a_shell() {
        let sh = if cfg!(windows) { "cmd" } else { "sh" };
        assert!(which(sh).is_some());
        assert!(which("definitely-not-a-real-binary-mito").is_none());
    }
}
