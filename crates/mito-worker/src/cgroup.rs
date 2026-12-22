//! The memory limit a worker actually lives under on Linux. In a container
//! (Docker, Kubernetes, LXC) or a limited systemd unit, /proc/meminfo still
//! shows the whole machine, but the kernel stops the cgroup at `memory.max`.
//! The scheduler is only right if the device reports the smaller of the two.

/// A cgroup memory limit and what the cgroup uses now, both in MB.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Limit {
    pub limit_mb: u64,
    pub used_mb: u64,
}

/// Bytes from a `memory.max` / `memory.limit_in_bytes` file; `None` for no limit.
pub fn parse_max(text: &str) -> Option<u64> {
    let v: u64 = text.trim().parse().ok()?;
    // cgroup v1 says "unlimited" with a number near i64::MAX.
    (v < 1 << 60).then_some(v)
}

/// The cgroup v2 path from `/proc/self/cgroup` (the `0::<path>` line).
pub fn v2_path(proc_self_cgroup: &str) -> Option<&str> {
    proc_self_cgroup.lines().find_map(|l| l.strip_prefix("0::")).map(str::trim)
}

/// Bytes really in use: the charged total minus inactive file cache, which
/// the kernel drops before it kills anything (the same figure `docker stats` shows).
pub fn working_set(current: u64, memory_stat: &str) -> u64 {
    let inactive = memory_stat
        .lines()
        .find_map(|l| l.strip_prefix("inactive_file ")?.trim().parse::<u64>().ok())
        .unwrap_or(0);
    current.saturating_sub(inactive)
}

/// Whether a job that ended this way was the kernel's doing: killed
/// (exit 137, or by a signal) while the device's own cgroup counted a new
/// OOM kill.
pub fn device_oom(exit_code: Option<i32>, kills_before: u64, kills_after: u64) -> bool {
    matches!(exit_code, None | Some(137)) && kills_after > kills_before
}

/// OOM kills counted so far in this process's cgroup and its ancestors (v2
/// counts are hierarchical, so the largest is the one that saw the most).
pub fn oom_kills() -> u64 {
    #[cfg(target_os = "linux")]
    {
        use std::path::Path;
        let root = Path::new("/sys/fs/cgroup");
        let Some(rel) = std::fs::read_to_string("/proc/self/cgroup").ok().as_deref().and_then(v2_path).map(str::to_owned) else {
            return 0;
        };
        let mut most = 0;
        let mut dir = root.join(rel.trim_start_matches('/'));
        loop {
            if let Ok(t) = std::fs::read_to_string(dir.join("memory.events")) {
                let n = t.lines().find_map(|l| l.strip_prefix("oom_kill ")?.trim().parse::<u64>().ok()).unwrap_or(0);
                most = most.max(n);
            }
            if dir == root || !dir.pop() || !dir.starts_with(root) {
                break;
            }
        }
        most
    }
    #[cfg(not(target_os = "linux"))]
    0
}

/// Total and available memory for the device, given what the OS reports and
/// the cgroup limit, if any.
pub fn apply(real_total_mb: u64, real_avail_mb: u64, limit: Option<Limit>) -> (u64, u64) {
    match limit {
        Some(l) if l.limit_mb < real_total_mb => (l.limit_mb, real_avail_mb.min(l.limit_mb.saturating_sub(l.used_mb))),
        _ => (real_total_mb, real_avail_mb),
    }
}

/// Memory to keep free inside a container: there is no desktop or OS in
/// there to protect, only the worker itself.
pub fn container_reserve_mb(total_mb: u64) -> u64 {
    (total_mb / 8).clamp(64, 4096)
}

/// The tightest memory limit over this process's cgroup and its parents,
/// with what that cgroup uses now. `None` off Linux or with no limit.
pub fn current() -> Option<Limit> {
    #[cfg(target_os = "linux")]
    {
        use std::path::Path;
        let read = |p: &Path| std::fs::read_to_string(p).ok();
        let mb = |b: u64| b / (1024 * 1024);
        let root = Path::new("/sys/fs/cgroup");
        if let Some(rel) = read(Path::new("/proc/self/cgroup")).as_deref().and_then(v2_path).map(str::to_owned) {
            let mut best: Option<Limit> = None;
            let mut dir = root.join(rel.trim_start_matches('/'));
            loop {
                if let Some(max) = read(&dir.join("memory.max")).as_deref().and_then(parse_max) {
                    let charged = read(&dir.join("memory.current")).and_then(|t| t.trim().parse().ok()).unwrap_or(0);
                    let used = working_set(charged, &read(&dir.join("memory.stat")).unwrap_or_default());
                    if best.is_none_or(|b| mb(max) < b.limit_mb) {
                        best = Some(Limit { limit_mb: mb(max), used_mb: mb(used) });
                    }
                }
                if dir == root || !dir.pop() || !dir.starts_with(root) {
                    break;
                }
            }
            if best.is_some() {
                return best;
            }
        }
        let v1 = root.join("memory");
        let max = read(&v1.join("memory.limit_in_bytes")).as_deref().and_then(parse_max)?;
        let charged = read(&v1.join("memory.usage_in_bytes")).and_then(|t| t.trim().parse().ok()).unwrap_or(0);
        // cgroup v1 names it total_inactive_file; v2 inactive_file.
        let stat = read(&v1.join("memory.stat")).unwrap_or_default().replace("total_inactive_file ", "inactive_file ");
        let used = working_set(charged, &stat);
        Some(Limit { limit_mb: mb(max), used_mb: mb(used) })
    }
    #[cfg(not(target_os = "linux"))]
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn max_means_no_limit() {
        assert_eq!(parse_max("max\n"), None);
        assert_eq!(parse_max("1073741824\n"), Some(1073741824));
        // cgroup v1 writes a huge number for "unlimited".
        assert_eq!(parse_max("9223372036854771712"), None);
        assert_eq!(parse_max(""), None);
    }

    #[test]
    fn finds_the_v2_line() {
        assert_eq!(v2_path("0::/\n"), Some("/"));
        assert_eq!(v2_path("12:memory:/docker/abc\n0::/user.slice/user-1000.slice\n"), Some("/user.slice/user-1000.slice"));
        assert_eq!(v2_path("12:memory:/docker/abc\n"), None);
    }

    #[test]
    fn a_tighter_cgroup_wins() {
        let l = Limit { limit_mb: 1024, used_mb: 300 };
        assert_eq!(apply(1962, 1500, Some(l)), (1024, 724));
        // The machine itself has less free than the cgroup would allow.
        assert_eq!(apply(1962, 400, Some(l)), (1024, 400));
        // A limit above physical RAM changes nothing.
        assert_eq!(apply(1962, 1500, Some(Limit { limit_mb: 8192, used_mb: 300 })), (1962, 1500));
        // Over the limit: nothing available, never an underflow.
        assert_eq!(apply(1962, 1500, Some(Limit { limit_mb: 640, used_mb: 700 })), (640, 0));
        assert_eq!(apply(1962, 1500, None), (1962, 1500));
    }

    #[test]
    fn page_cache_the_kernel_can_drop_is_not_used() {
        let stat = "anon 104857600\nfile 524288000\ninactive_file 419430400\nactive_file 104857600\n";
        // 600 MB charged, 400 MB of it inactive file cache: 200 MB really in use.
        assert_eq!(working_set(629145600, stat), 209715200);
        assert_eq!(working_set(629145600, ""), 629145600);
        // Never below zero, whatever the counters say.
        assert_eq!(working_set(100, "inactive_file 4096\n"), 0);
    }

    #[test]
    fn a_kill_while_the_device_ran_out_is_an_oom() {
        assert!(device_oom(Some(137), 2, 3));
        assert!(device_oom(None, 0, 1));
        // The counter didn't move: something else killed it.
        assert!(!device_oom(Some(137), 3, 3));
        // It exited on its own, even if a neighbour was killed meanwhile.
        assert!(!device_oom(Some(1), 0, 1));
        assert!(!device_oom(Some(0), 0, 1));
    }

    #[test]
    fn small_reserve_inside_a_container() {
        assert_eq!(container_reserve_mb(640), 80);
        assert_eq!(container_reserve_mb(256), 64);
        assert_eq!(container_reserve_mb(64_000), 4096);
    }
}
