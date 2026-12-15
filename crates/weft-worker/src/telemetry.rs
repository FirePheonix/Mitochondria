//! Hardware telemetry: CPU, memory, storage, battery, and a process table
//! used to measure each job's whole process tree.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use sysinfo::{Disks, ProcessRefreshKind, ProcessesToUpdate, RefreshKind, System};
use weft_proto::{Battery, Platform, Resources};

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
    /// Resident memory of `root` and all its descendants, in MB.
    pub fn tree_mem_mb(&self, root: u32) -> u64 {
        if !self.procs.contains_key(&root) {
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
            data_dir: data_dir.to_path_buf(),
            sim,
            battery_cache: None,
        }
    }

    pub fn platform(&self) -> Platform {
        self.sim.platform.unwrap_or_else(platform::detect)
    }

    pub fn processes(&mut self) -> ProcSnapshot {
        self.sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing().with_memory());
        let procs = self
            .sys
            .processes()
            .iter()
            .map(|(pid, p)| (pid.as_u32(), (p.parent().map(|pp| pp.as_u32()), p.memory())))
            .collect();
        ProcSnapshot { procs }
    }

    /// `jobs_mem_mb`: what Weft's own jobs use right now (for simulated memory).
    pub fn resources(&mut self, jobs_mem_mb: u64, policy: &Policy) -> Resources {
        self.sys.refresh_memory();
        self.sys.refresh_cpu_usage();
        let mb = |b: u64| b / (1024 * 1024);
        let real_total = mb(self.sys.total_memory());
        let real_avail = mb(self.sys.available_memory());
        let (mem_total_mb, mem_available_mb) = match self.sim.mem_mb {
            // A simulated device: its "OS" uses nothing, its jobs use what they use.
            Some(sim) => (sim, sim.saturating_sub(jobs_mem_mb).min(real_avail)),
            None => (real_total, real_avail),
        };
        let cpu_cores = self.sim.cpus.unwrap_or_else(|| self.sys.cpus().len().max(1) as u32);

        if let Some(d) = self.disks.as_mut() {
            d.refresh(true);
        }
        let disk = self
            .disks
            .iter()
            .flat_map(|d| d.iter())
            .filter(|d| self.data_dir.starts_with(d.mount_point()) || d.mount_point() == Path::new("/"))
            .max_by_key(|d| d.mount_point().as_os_str().len());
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

pub fn judge(battery: &Option<Battery>, policy: &Policy) -> (bool, Option<String>) {
    match battery {
        Some(b) if !b.charging && policy.only_when_charging => (false, Some("waiting for a charger".into())),
        Some(b) if !b.charging && b.percent < policy.min_battery => {
            (false, Some(format!("battery {:.0}% below {:.0}%", b.percent, policy.min_battery)))
        }
        _ => (true, None),
    }
}

/// `{"percent": 64, "charging": false}`, written by whoever can see the
/// battery when the worker can't: the Android app runs the worker as a plain
/// process, and apps may not read /sys/class/power_supply.
fn parse_battery_file(bytes: &[u8]) -> Option<Battery> {
    let v: serde_json::Value = serde_json::from_slice(bytes).ok()?;
    let percent = v.get("percent")?.as_f64()? as f32;
    let charging = v.get("charging").and_then(|c| c.as_bool()).unwrap_or(false);
    Some(Battery { percent, charging })
}

fn read_battery() -> Option<Battery> {
    if let Some(path) = std::env::var_os("WEFT_BATTERY_FILE") {
        return parse_battery_file(&std::fs::read(path).ok()?);
    }
    if platform::is_termux() {
        let out = std::process::Command::new("termux-battery-status").output().ok()?;
        let v: serde_json::Value = serde_json::from_slice(&out.stdout).ok()?;
        let percent = v.get("percentage")?.as_f64()? as f32;
        let status = v.get("status").and_then(|s| s.as_str()).unwrap_or("");
        let plugged = v.get("plugged").and_then(|s| s.as_str()).unwrap_or("UNPLUGGED");
        return Some(Battery { percent, charging: status == "CHARGING" || status == "FULL" || plugged != "UNPLUGGED" });
    }
    #[cfg(target_os = "linux")]
    {
        for entry in std::fs::read_dir("/sys/class/power_supply").ok()?.flatten() {
            let p = entry.path();
            let Ok(kind) = std::fs::read_to_string(p.join("type")) else { continue };
            if kind.trim() != "Battery" {
                continue;
            }
            let percent: f32 = std::fs::read_to_string(p.join("capacity")).ok()?.trim().parse().ok()?;
            let status = std::fs::read_to_string(p.join("status")).unwrap_or_default();
            let s = status.trim();
            return Some(Battery { percent, charging: s == "Charging" || s == "Full" || s == "Not charging" });
        }
        None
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
}
