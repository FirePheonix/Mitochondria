//! Disk used by job workspaces, and cleaning them up.
//!
//! A finished job's workspace is kept for a while so its files can be looked
//! at, then removed. If the workspaces outgrow what the owner shares, the
//! oldest finished ones go first. A running job's workspace is never touched.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

const MB: u64 = 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Sweep {
    /// MB still used after cleaning.
    pub used_mb: u64,
    pub removed: usize,
    pub freed_mb: u64,
}

/// Measure every workspace under `root`, remove finished ones older than
/// `keep`, then remove the oldest finished ones until the total fits
/// `budget_mb`.
pub fn sweep(root: &Path, running: &HashSet<String>, budget_mb: Option<u64>, keep: Duration) -> Sweep {
    let Ok(entries) = std::fs::read_dir(root) else { return Sweep::default() };
    let now = SystemTime::now();
    // (path, bytes, last change, running)
    let mut all: Vec<(PathBuf, u64, SystemTime, bool)> = entries
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
        // Only directories this worker could have made; never touch anything else.
        .filter(|e| e.file_name().to_str().is_some_and(crate::exec::valid_job_id))
        .map(|e| {
            let path = e.path();
            let (bytes, newest) = dir_size(&path);
            let is_running = running.contains(&e.file_name().to_string_lossy().to_string());
            (path, bytes, newest, is_running)
        })
        .collect();

    let mut out = Sweep::default();
    let remove = |p: &Path, bytes: u64, out: &mut Sweep| {
        if std::fs::remove_dir_all(p).is_ok() || !p.exists() {
            out.removed += 1;
            out.freed_mb += bytes / MB;
            true
        } else {
            false
        }
    };

    all.retain(|(p, bytes, changed, running)| {
        let expired = !running && now.duration_since(*changed).unwrap_or_default() > keep;
        !(expired && remove(p, *bytes, &mut out))
    });

    if let Some(budget) = budget_mb {
        let mut total: u64 = all.iter().map(|w| w.1).sum();
        let mut finished: Vec<&(PathBuf, u64, SystemTime, bool)> = all.iter().filter(|w| !w.3).collect();
        finished.sort_by_key(|w| w.2);
        for (p, bytes, _, _) in finished {
            if total / MB <= budget {
                break;
            }
            if remove(p, *bytes, &mut out) {
                total -= bytes;
            }
        }
        out.used_mb = total / MB;
    } else {
        out.used_mb = all.iter().map(|w| w.1).sum::<u64>() / MB;
    }
    out
}

/// Total size of a directory tree (not following links) and when a file in
/// it last changed (the directory's own time if it holds no files).
pub(crate) fn dir_size(root: &Path) -> (u64, SystemTime) {
    let mut total = 0u64;
    let mut newest: Option<SystemTime> = None;
    let mut stack = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        let Ok(rd) = std::fs::read_dir(&dir) else { continue };
        for e in rd.flatten() {
            let Ok(meta) = e.metadata() else { continue };
            if meta.is_dir() {
                stack.push(e.path());
            } else if meta.is_file() {
                total += meta.len();
                if let Ok(m) = meta.modified() {
                    newest = Some(newest.map_or(m, |n| n.max(m)));
                }
            }
        }
    }
    let newest = newest
        .or_else(|| std::fs::symlink_metadata(root).and_then(|m| m.modified()).ok())
        .unwrap_or(SystemTime::UNIX_EPOCH);
    (total, newest)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make(root: &Path, name: &str, mb: usize, age: Duration) {
        let d = root.join(name);
        std::fs::create_dir_all(d.join("sub")).unwrap();
        let f = d.join("sub").join("data.bin");
        std::fs::write(&f, vec![0u8; mb * MB as usize]).unwrap();
        let file = std::fs::File::options().write(true).open(&f).unwrap();
        file.set_modified(SystemTime::now() - age).unwrap();
    }

    #[test]
    fn removes_expired_then_oldest_until_within_budget() {
        let root = std::env::temp_dir().join(format!("weft-ws-test-{}", weft_proto::new_id()));
        make(&root, "old", 2, Duration::from_secs(48 * 3600));
        make(&root, "a", 3, Duration::from_secs(3 * 3600));
        make(&root, "b", 3, Duration::from_secs(2 * 3600));
        make(&root, "run", 4, Duration::from_secs(72 * 3600));
        let running: HashSet<String> = ["run".to_string()].into();
        let keep = Duration::from_secs(24 * 3600);

        // No budget: only the expired finished one goes; the running one stays
        // however old it is.
        let s = sweep(&root, &running, None, keep);
        assert_eq!((s.removed, s.used_mb), (1, 10));
        assert!(!root.join("old").exists() && root.join("run").exists());

        // 8 MB budget: the oldest finished workspace ("a") goes, then it fits.
        let s = sweep(&root, &running, Some(8), keep);
        assert_eq!((s.removed, s.freed_mb, s.used_mb), (1, 3, 7));
        assert!(!root.join("a").exists() && root.join("b").exists());

        // A budget smaller than the running job alone: only finished ones go.
        let s = sweep(&root, &running, Some(1), keep);
        assert_eq!(s.used_mb, 4);
        assert!(root.join("run").exists());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn ignores_directories_that_are_not_job_ids() {
        let root = std::env::temp_dir().join(format!("weft-ws-test-{}", weft_proto::new_id()));
        make(&root, "not a job.id", 1, Duration::from_secs(48 * 3600));
        make(&root, "fine", 1, Duration::from_secs(48 * 3600));
        let s = sweep(&root, &HashSet::new(), None, Duration::from_secs(3600));
        assert_eq!(s.removed, 1);
        assert!(root.join("not a job.id").exists() && !root.join("fine").exists());
        let _ = std::fs::remove_dir_all(&root);
    }
}
