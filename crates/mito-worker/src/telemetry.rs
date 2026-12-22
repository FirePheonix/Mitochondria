//! Hardware telemetry: CPU, memory, storage, battery, and a process table
//! used to measure each job's whole process tree.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use sysinfo::{Disks, ProcessRefreshKind, ProcessesToUpdate, RefreshKind, System};
use mito_proto::{Battery, Platform, Resources};

use crate::platform;

/// Overrides that make one machine pretend to be another (local testing of
/// phones, small laptops and low batteries without the hardware).
#[derive(Clone, Debug, Default)]
pub struct Simulation {
    pub mem_mb: Option<u64>,
    pub cpus: Option<u32>,
    pub battery: Option<f32>,
    pub platform: Option<Platform>,
}

/// When the device stops taking new work.
#[derive(Clone, Debug)]
pub struct Policy {
    /// Below this battery percentage, and not charging, accept nothing.
    pub min_battery: f32,
    /// Accept work only while charging (battery devices only).
    pub only_when_charging: bool,
}

/// pid -> (parent pid, resident bytes)
#[derive(Default, Clone)]
pub struct ProcSnapshot {
    procs: HashMap<u32, (Option<u32>, u64)>,
}

impl ProcSnapshot {
    /// Resident memory of one process alone, in MB.
    pub fn process_mem_mb(&self, pid: u32) -> u64 {
        self.procs.get(&pid).map(|p| p.1).unwrap_or(0) / (1024 * 1024)
    }

    /// Resident memory of `root` and all its descendants, in MB.
    ///
    /// This follows parent pids, so a daemon that double-forked or called
    /// `setsid` and was reparented to init is NOT counted (nor reached by a
    /// process-group kill or SIGSTOP). Where a Linux cgroup holds the job, use
    /// [`ProcSnapshot::job_mem_mb`] with the cgroup's member pids instead.
    pub fn tree_mem_mb(&self, root: u32) -> u64 {
        self.job_mem_mb(root, &[])
    }

    /// Resident memory of `root`'s descendants plus every pid in `members`
    /// (the job's cgroup membership), each counted once, in MB.
    pub fn job_mem_mb(&self, root: u32, members: &[u32]) -> u64 {
        if !self.procs.contains_key(&root) && members.is_empty() {
            return 0;
        }
        let mut children: HashMap<u32, Vec<u32>> = HashMap::new();
        for (&pid, &(parent, _)) in &self.procs {
            if let Some(p) = parent {
                children.entry(p).or_default().push(pid);
            }
        }
        let mut total = 0u64;
        let mut stack = vec![root];
        stack.extend_from_slice(members);
        let mut seen = std::collections::HashSet::new();
        while let Some(pid) = stack.pop() {
            if !seen.insert(pid) {
                continue;
            }
            total += self.procs.get(&pid).map(|p| p.1).unwrap_or(0);
            if let Some(kids) = children.get(&pid) {
                stack.extend(kids);
            }
        }
        total / (1024 * 1024)
    }
}

pub struct Probe {
    sys: System,
    disks: Option<Disks>,
    data_dir: PathBuf,
    sim: Simulation,
    battery_cache: Option<(Instant, Option<Battery>)>,
}

impl Probe {
    pub fn new(data_dir: &Path, sim: Simulation) -> Probe {
        let mut sys = System::new_with_specifics(RefreshKind::everything().without_processes())
            .or_else(|_| System::new())
            .expect("cannot read system information");
        sys.refresh_cpu_usage();
        Probe {
            sys,
            disks: Disks::new_with_refreshed_list().ok(),
            data_dir: normalize_path(data_dir),
            sim,
            battery_cache: None,
        }
    }

    pub fn platform(&self) -> Platform {
        self.sim.platform.unwrap_or_else(platform::detect)
    }

    pub fn processes(&mut self) -> ProcSnapshot {
        self.sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing().with_memory().without_tasks());
        let procs = self
            .sys
            .processes()
            .iter()
            .map(|(pid, p)| (pid.as_u32(), (p.parent().map(|pp| pp.as_u32()), p.memory())))
            .collect();
        ProcSnapshot { procs }
    }

    /// `jobs_mem_mb`: what Mitochondria's own jobs use right now (for simulated memory).
    pub fn resources(&mut self, jobs_mem_mb: u64, policy: &Policy) -> Resources {
        self.sys.refresh_memory();
        self.sys.refresh_cpu_usage();
        let mb = |b: u64| b / (1024 * 1024);
        let real_total = mb(self.sys.total_memory());
        let real_avail = mb(self.sys.available_memory());
        let (mem_total_mb, mem_available_mb) = match self.sim.mem_mb {
            // A simulated device: its "OS" uses nothing, its jobs use what they use.
            Some(sim) => (sim, sim.saturating_sub(jobs_mem_mb).min(real_avail)),
            // In a container, the cgroup limit is the device's real size.
            None => crate::cgroup::apply(real_total, real_avail, crate::cgroup::current()),
        };
        let cpu_cores = self.sim.cpus.unwrap_or_else(|| self.sys.cpus().len().max(1) as u32);

        if let Some(d) = self.disks.as_mut() {
            d.refresh(true);
        }
        let disk = self.disks.iter().flat_map(|d| d.iter()).collect::<Vec<_>>();
        let mounts: Vec<PathBuf> = disk.iter().map(|d| d.mount_point().to_path_buf()).collect();
        let disk = pick_mount(&self.data_dir, &mounts).map(|i| disk[i]);
        let (disk_total_mb, disk_available_mb) = disk.map(|d| (mb(d.total_space()), mb(d.available_space()))).unwrap_or((0, 0));

        let battery = self.battery();
        let (accepting, not_accepting_reason) = judge(&battery, policy);
        Resources {
            cpu_cores,
            cpu_usage: self.sys.global_cpu_usage(),
            mem_total_mb,
            mem_available_mb,
            disk_total_mb,
            disk_available_mb,
            battery,
            accepting,
            not_accepting_reason,
            // Filled in by the worker, which owns the sharing settings.
            share: Default::default(),
            mito_mem_mb: 0,
            signed_out: Vec::new(),
        }
    }

    fn battery(&mut self) -> Option<Battery> {
        if let Some(p) = self.sim.battery {
            return Some(Battery { percent: p, charging: false });
        }
        if let Some((at, b)) = &self.battery_cache
            && at.elapsed() < Duration::from_secs(30) {
                return b.clone();
            }
        let b = read_battery();
        self.battery_cache = Some((Instant::now(), b.clone()));
        b
    }
}

/// Absolute form of `p` without a Windows `\\?\` prefix, so it can be compared
/// with disk mount points.
fn normalize_path(p: &Path) -> PathBuf {
    let abs = std::fs::canonicalize(p).or_else(|_| std::path::absolute(p)).unwrap_or_else(|_| p.to_path_buf());
    strip_verbatim(&abs)
}

fn strip_verbatim(p: &Path) -> PathBuf {
    let s = p.to_string_lossy();
    if let Some(rest) = s.strip_prefix(r"\\?\UNC\") {
        PathBuf::from(format!(r"\\{rest}"))
    } else if let Some(rest) = s.strip_prefix(r"\\?\") {
        PathBuf::from(rest.to_string())
    } else {
        p.to_path_buf()
    }
}

/// Index of the mount point containing `dir`: the longest one that is a path
/// prefix (case-insensitive and separator-agnostic on Windows).
fn pick_mount(dir: &Path, mounts: &[PathBuf]) -> Option<usize> {
    let key = |p: &Path| -> PathBuf {
        let p = strip_verbatim(p);
        if cfg!(windows) { PathBuf::from(p.to_string_lossy().to_lowercase().replace('/', "\\")) } else { p }
    };
    let dir = key(dir);
    mounts
        .iter()
        .enumerate()
        .filter(|(_, m)| dir.starts_with(key(m)))
        .max_by_key(|(_, m)| key(m).components().count())
        .map(|(i, _)| i)
}

pub fn judge(battery: &Option<Battery>, policy: &Policy) -> (bool, Option<String>) {
    match battery {
        Some(b) if !b.charging && policy.only_when_charging => (false, Some("waiting for a charger".into())),
        Some(b) if !b.charging && b.percent < policy.min_battery => {
            (false, Some(format!("battery {:.0}% below {:.0}%", b.percent, policy.min_battery)))
        }
        _ => (true, None),
    }
}

/// A battery file older than this is from a dead service: battery unknown.
const BATTERY_FILE_MAX_AGE: Duration = Duration::from_secs(120);

/// `{"percent": 64, "charging": false}`, written by whoever can see the
/// battery when the worker can't: the Android app runs the worker as a plain
/// process, and apps may not read /sys/class/power_supply.
fn parse_battery_file(bytes: &[u8]) -> Option<Battery> {
    let v: serde_json::Value = serde_json::from_slice(bytes).ok()?;
    let percent = v.get("percent")?.as_f64()?;
    if !percent.is_finite() {
        return None;
    }
    let charging = v.get("charging").and_then(|c| c.as_bool()).unwrap_or(false);
    Some(Battery { percent: percent.clamp(0.0, 100.0) as f32, charging })
}

/// Read the battery file unless it is older than `BATTERY_FILE_MAX_AGE`.
fn read_battery_file(path: &Path) -> Option<Battery> {
    let age = std::fs::metadata(path).ok()?.modified().ok()?.elapsed().unwrap_or_default();
    if age > BATTERY_FILE_MAX_AGE {
        return None;
    }
    parse_battery_file(&std::fs::read(path).ok()?)
}

/// `termux-battery-status` JSON.
fn parse_termux_battery(bytes: &[u8]) -> Option<Battery> {
    let v: serde_json::Value = serde_json::from_slice(bytes).ok()?;
    let percent = v.get("percentage")?.as_f64()?;
    if !percent.is_finite() {
        return None;
    }
    let status = v.get("status").and_then(|s| s.as_str()).unwrap_or("");
    let plugged = v.get("plugged").and_then(|s| s.as_str()).unwrap_or("UNPLUGGED");
    Some(Battery { percent: percent.clamp(0.0, 100.0) as f32, charging: status == "CHARGING" || status == "FULL" || plugged != "UNPLUGGED" })
}

/// Run a command, giving up (and killing it) after `timeout`. Returns stdout
/// of a command that exited successfully in time.
fn output_with_timeout(mut cmd: std::process::Command, timeout: Duration) -> Option<Vec<u8>> {
    use std::io::Read;
    use std::process::Stdio;
    let mut child = cmd.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().ok()?;
    let mut stdout = child.stdout.take()?;
    // Read on a thread so a full pipe cannot stall the child.
    let reader = std::thread::spawn(move || {
        let mut buf = Vec::new();
        let _ = stdout.read_to_end(&mut buf);
        buf
    });
    let start = Instant::now();
    let status = loop {
        match child.try_wait() {
            Ok(Some(s)) => break Some(s),
            Ok(None) if start.elapsed() < timeout => std::thread::sleep(Duration::from_millis(20)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                break None;
            }
        }
    };
    // After a kill a grandchild may still hold the pipe; do not wait for it.
    let status = status?;
    let buf = reader.join().ok()?;
    status.success().then_some(buf)
}

/// Do not retry a failing `termux-battery-status` (Termux:API missing or not
/// permitted) for this long.
const TERMUX_BACKOFF: Duration = Duration::from_secs(300);
static TERMUX_FAILED_AT: std::sync::Mutex<Option<Instant>> = std::sync::Mutex::new(None);

fn read_termux_battery() -> Option<Battery> {
    if let Ok(g) = TERMUX_FAILED_AT.lock()
        && g.is_some_and(|t| t.elapsed() < TERMUX_BACKOFF)
    {
        return None;
    }
    let out = output_with_timeout(std::process::Command::new("termux-battery-status"), Duration::from_secs(2));
    let parsed = out.and_then(|o| parse_termux_battery(&o));
    if let Ok(mut g) = TERMUX_FAILED_AT.lock() {
        *g = if parsed.is_none() { Some(Instant::now()) } else { None };
    }
    parsed
}

/// Read a `/sys/class/power_supply`-shaped directory. The device battery is
/// the `BAT*` entry if there is one, else the first readable battery; entries
/// with `scope` = `Device` (a wireless mouse, a stylus) are not the host's.
/// An unreadable entry is skipped, not fatal. "Unknown" and "Not charging"
/// count as charging only while a mains/USB supply is online.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn read_sysfs_battery(root: &Path) -> Option<Battery> {
    let mut names: Vec<_> = std::fs::read_dir(root).ok()?.flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect();
    names.sort();
    let read = |dir: &Path, f: &str| std::fs::read_to_string(dir.join(f)).ok().map(|s| s.trim().to_string());
    let mut ac_online = false;
    let mut best: Option<(bool, f32, String)> = None; // (is BAT*, percent, status)
    for name in &names {
        let dir = root.join(name);
        let Some(kind) = read(&dir, "type") else { continue };
        match kind.as_str() {
            "Mains" => ac_online |= read(&dir, "online").as_deref() == Some("1"),
            k if k.starts_with("USB") => ac_online |= read(&dir, "online").as_deref() == Some("1"),
            "Battery" => {
                if read(&dir, "scope").as_deref() == Some("Device") {
                    continue;
                }
                let Some(percent) = read(&dir, "capacity").and_then(|c| c.parse::<f32>().ok()).filter(|p| p.is_finite()) else { continue };
                let status = read(&dir, "status").unwrap_or_default();
                let is_bat = name.starts_with("BAT");
                if best.as_ref().is_none_or(|b| is_bat && !b.0) {
                    best = Some((is_bat, percent.clamp(0.0, 100.0), status));
                }
            }
            _ => {}
        }
    }
    let (_, percent, status) = best?;
    let charging = match status.as_str() {
        "Charging" | "Full" => true,
        "Unknown" | "Not charging" => ac_online,
        _ => false,
    };
    Some(Battery { percent, charging })
}

fn read_battery() -> Option<Battery> {
    if let Some(path) = std::env::var_os("MITO_BATTERY_FILE") {
        return read_battery_file(Path::new(&path));
    }
    if platform::is_termux() {
        return read_termux_battery();
    }
    #[cfg(target_os = "linux")]
    {
        read_sysfs_battery(Path::new("/sys/class/power_supply"))
    }
    #[cfg(target_os = "macos")]
    {
        let out = std::process::Command::new("pmset").args(["-g", "batt"]).output().ok()?;
        let text = String::from_utf8_lossy(&out.stdout);
        let line = text.lines().find(|l| l.contains('%'))?;
        let pct = line.split('%').next()?.rsplit(|c: char| !c.is_ascii_digit()).next()?.parse().ok()?;
        Some(Battery { percent: pct, charging: !line.contains("discharging") })
    }
    #[cfg(not(any(target_os = "linux", target_os = "macos")))]
    {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn battery_file_from_the_android_app() {
        let b = parse_battery_file(br#"{"percent": 64.0, "charging": true}"#).unwrap();
        assert_eq!((b.percent, b.charging), (64.0, true));
        assert!(!parse_battery_file(br#"{"percent": 12}"#).unwrap().charging);
        assert!(parse_battery_file(b"{}").is_none());
    }

    #[test]
    fn tree_memory_sums_descendants() {
        let mb = 1024 * 1024;
        let mut s = ProcSnapshot::default();
        s.procs.insert(1, (None, 10 * mb));
        s.procs.insert(2, (Some(1), 20 * mb));
        s.procs.insert(3, (Some(2), 30 * mb));
        s.procs.insert(4, (None, 40 * mb));
        assert_eq!(s.tree_mem_mb(1), 60);
        assert_eq!(s.tree_mem_mb(2), 50);
        assert_eq!(s.tree_mem_mb(99), 0);
    }

    /// Linux lists every thread under /proc/<pid>/task, and each one reports
    /// the whole process's memory. A process with many threads must still
    /// count once, or a Node agent shows up at ten times its size.
    #[cfg(target_os = "linux")]
    #[test]
    fn threads_do_not_multiply_a_process_memory() {
        let block = vec![1u8; 64 * 1024 * 1024];
        std::hint::black_box(&block);
        let stop = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
        let threads: Vec<_> = (0..6)
            .map(|_| {
                let stop = stop.clone();
                std::thread::spawn(move || while !stop.load(std::sync::atomic::Ordering::Relaxed) {
                    std::thread::sleep(Duration::from_millis(20));
                })
            })
            .collect();
        let rss_mb = std::fs::read_to_string("/proc/self/status")
            .unwrap()
            .lines()
            .find_map(|l| l.strip_prefix("VmRSS:"))
            .and_then(|v| v.trim().trim_end_matches("kB").trim().parse::<u64>().ok())
            .unwrap()
            / 1024;
        let dir = std::env::temp_dir().join(format!("mito-threads-{}", std::process::id()));
        let mut probe = Probe::new(&dir, Simulation::default());
        let counted = probe.processes().job_mem_mb(std::process::id(), &[]);
        stop.store(true, std::sync::atomic::Ordering::Relaxed);
        threads.into_iter().for_each(|t| t.join().unwrap());
        assert!(rss_mb >= 64, "rss {rss_mb} MB");
        assert!(counted <= rss_mb + rss_mb / 2, "counted {counted} MB for a process using {rss_mb} MB");
    }

    #[test]
    fn battery_policy() {
        let p = Policy { min_battery: 30.0, only_when_charging: false };
        assert!(judge(&None, &p).0);
        assert!(!judge(&Some(Battery { percent: 20.0, charging: false }), &p).0);
        assert!(judge(&Some(Battery { percent: 20.0, charging: true }), &p).0);
        let p = Policy { min_battery: 0.0, only_when_charging: true };
        assert!(!judge(&Some(Battery { percent: 90.0, charging: false }), &p).0);
    }

    #[test]
    fn simulated_memory_is_reported() {
        let dir = std::env::temp_dir();
        let mut probe = Probe::new(&dir, Simulation { mem_mb: Some(3000), cpus: Some(4), ..Default::default() });
        let r = probe.resources(1000, &Policy { min_battery: 0.0, only_when_charging: false });
        assert_eq!(r.mem_total_mb, 3000);
        assert!(r.mem_available_mb <= 2000);
        assert_eq!(r.cpu_cores, 4);
    }

    fn tmpdir(tag: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("mito-tel-{tag}-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    fn supply(root: &Path, name: &str, files: &[(&str, &str)]) {
        let d = root.join(name);
        std::fs::create_dir_all(&d).unwrap();
        for (f, v) in files {
            std::fs::write(d.join(f), format!("{v}\n")).unwrap();
        }
    }

    #[test]
    fn sysfs_prefers_the_host_battery_and_skips_peripherals() {
        let r = tmpdir("sys");
        supply(&r, "hidpp_battery_0", &[("type", "Battery"), ("scope", "Device"), ("capacity", "5"), ("status", "Discharging")]);
        supply(&r, "BAT0", &[("type", "Battery"), ("capacity", "71"), ("status", "Discharging")]);
        supply(&r, "AC", &[("type", "Mains"), ("online", "0")]);
        let b = read_sysfs_battery(&r).unwrap();
        assert_eq!((b.percent, b.charging), (71.0, false));
        std::fs::remove_dir_all(r).ok();
    }

    #[test]
    fn sysfs_skips_unreadable_entries_and_reads_ac_for_unknown() {
        let r = tmpdir("sys2");
        supply(&r, "BAT0", &[("type", "Battery")]); // no capacity
        supply(&r, "BAT1", &[("type", "Battery"), ("capacity", "88"), ("status", "Not charging")]);
        assert!(!read_sysfs_battery(&r).unwrap().charging);
        supply(&r, "ACAD", &[("type", "Mains"), ("online", "1")]);
        let b = read_sysfs_battery(&r).unwrap();
        assert_eq!((b.percent, b.charging), (88.0, true));
        let r2 = tmpdir("sys3");
        supply(&r2, "ucsi-source-psy", &[("type", "USB"), ("online", "1")]);
        supply(&r2, "BAT0", &[("type", "Battery"), ("capacity", "150"), ("status", "Unknown")]);
        let b = read_sysfs_battery(&r2).unwrap();
        assert_eq!((b.percent, b.charging), (100.0, true));
        let r3 = tmpdir("sys4");
        assert!(read_sysfs_battery(&r3).is_none());
        for d in [r, r2, r3] {
            std::fs::remove_dir_all(d).ok();
        }
    }

    #[test]
    fn battery_file_is_clamped_and_must_be_fresh() {
        assert_eq!(parse_battery_file(br#"{"percent": 250}"#).unwrap().percent, 100.0);
        assert_eq!(parse_battery_file(br#"{"percent": -3}"#).unwrap().percent, 0.0);
        assert!(parse_battery_file(br#"{"percent": "x"}"#).is_none());
        let d = tmpdir("bf");
        let f = d.join("battery.json");
        std::fs::write(&f, r#"{"percent": 55, "charging": true}"#).unwrap();
        assert_eq!(read_battery_file(&f).unwrap().percent, 55.0);
        let old = std::time::SystemTime::now() - Duration::from_secs(600);
        std::fs::File::options().write(true).open(&f).unwrap().set_modified(old).unwrap();
        assert!(read_battery_file(&f).is_none());
        std::fs::remove_dir_all(d).ok();
    }

    #[test]
    fn termux_status_parses() {
        let b = parse_termux_battery(br#"{"percentage": 40, "status": "DISCHARGING", "plugged": "UNPLUGGED"}"#).unwrap();
        assert_eq!((b.percent, b.charging), (40.0, false));
        assert!(parse_termux_battery(br#"{"percentage": 40, "plugged": "PLUGGED_USB"}"#).unwrap().charging);
        assert!(parse_termux_battery(b"not json").is_none());
    }

    #[test]
    fn a_hanging_command_is_killed_at_the_timeout() {
        let cmd = if cfg!(windows) {
            let mut c = std::process::Command::new("ping");
            c.args(["-n", "20", "127.0.0.1"]);
            c
        } else {
            let mut c = std::process::Command::new("sleep");
            c.arg("20");
            c
        };
        let t = Instant::now();
        assert!(output_with_timeout(cmd, Duration::from_millis(300)).is_none());
        assert!(t.elapsed() < Duration::from_secs(5));
        let ok = if cfg!(windows) {
            let mut c = std::process::Command::new("cmd");
            c.args(["/C", "echo hi"]);
            c
        } else {
            let mut c = std::process::Command::new("echo");
            c.arg("hi");
            c
        };
        assert!(String::from_utf8_lossy(&output_with_timeout(ok, Duration::from_secs(5)).unwrap()).contains("hi"));
    }

    #[test]
    fn disk_matches_the_longest_mount_and_ignores_verbatim_prefixes() {
        let mounts: Vec<PathBuf> = if cfg!(windows) { vec!["C:\\".into(), "D:\\".into(), "D:\\data".into()] } else { vec!["/".into(), "/home".into(), "/home/x".into()] };
        let (inside, root) = if cfg!(windows) { ("D:\\data\\mito", "C:\\Users") } else { ("/home/x/mito", "/var/lib") };
        assert_eq!(pick_mount(Path::new(inside), &mounts), Some(2));
        assert_eq!(pick_mount(Path::new(root), &mounts), Some(0));
        if cfg!(windows) {
            assert_eq!(pick_mount(Path::new(r"\\?\D:\data\mito"), &mounts), Some(2));
            assert_eq!(pick_mount(Path::new("d:/data/mito"), &mounts), Some(2));
            assert_eq!(strip_verbatim(Path::new(r"\\?\UNC\srv\share")), PathBuf::from(r"\\srv\share"));
        }
        // A relative data dir resolves against the working directory.
        let n = normalize_path(Path::new("."));
        assert!(n.is_absolute() && !n.to_string_lossy().starts_with(r"\\?\"));
    }

    #[test]
    fn job_memory_counts_cgroup_members_that_left_the_tree() {
        let mb = 1024 * 1024;
        let mut s = ProcSnapshot::default();
        s.procs.insert(1, (None, 10 * mb));
        s.procs.insert(2, (Some(1), 20 * mb));
        s.procs.insert(7, (Some(1000), 100 * mb)); // setsid daemon, reparented away
        assert_eq!(s.tree_mem_mb(1), 30);
        assert_eq!(s.job_mem_mb(1, &[1, 2, 7]), 130);
        assert_eq!(s.job_mem_mb(99, &[]), 0);
    }
}
