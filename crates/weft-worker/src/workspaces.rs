//! Disk used by job workspaces, and cleaning them up.
//!
//! A finished job's workspace is kept for a while so its files can be looked
//! at, then removed. If the workspaces outgrow what the owner shares, the
//! oldest finished ones go first. A running job's workspace is never touched.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

const MB: u64 = 1024 * 1024;

/// How long a workspace that an agent session can still be continued in is
/// kept, counted from the end of the chain's newest job, whatever else says.
pub const SESSION_KEEP: Duration = Duration::from_secs(24 * 3600);

// A continued job runs in the folder of the job it continues, so a chain of
// continuations shares one folder (named after the first job). Two small files
// next to the folders, never inside them (the job's own changes would show
// them), record that:
//   `<job id>.redirect`  the folder a later job's workspace really is
//   `<folder>.session`   touched whenever an agent job runs or ends there, so
//                        its time is when the chain's newest session ended
const REDIRECT: &str = "redirect";
const SESSION: &str = "session";

/// The folder `job_id` ran (or runs) in, if it still exists.
pub fn resolve(root: &Path, job_id: &str) -> Option<PathBuf> {
    let direct = root.join(job_id);
    if direct.is_dir() {
        return Some(direct);
    }
    let name = std::fs::read_to_string(root.join(format!("{job_id}.{REDIRECT}"))).ok()?;
    let name = name.trim();
    if !crate::exec::valid_job_id(name) {
        return None;
    }
    let dir = root.join(name);
    dir.is_dir().then_some(dir)
}

/// Record that `job_id`'s workspace is the folder `ws`.
pub fn link(root: &Path, job_id: &str, ws: &Path) {
    let Some(name) = ws.file_name().and_then(|n| n.to_str()) else { return };
    if name != job_id {
        let _ = std::fs::write(root.join(format!("{job_id}.{REDIRECT}")), name);
    }
}

/// Note that an agent session just ran or ended in `ws`.
pub fn touch_session(ws: &Path) {
    let (Some(root), Some(name)) = (ws.parent(), ws.file_name().and_then(|n| n.to_str())) else { return };
    let _ = std::fs::write(root.join(format!("{name}.{SESSION}")), b"");
}

pub(crate) fn session_fresh(root: &Path, name: &str, now: SystemTime) -> bool {
    std::fs::metadata(root.join(format!("{name}.{SESSION}")))
        .and_then(|m| m.modified())
        .is_ok_and(|t| now.duration_since(t).unwrap_or_default() < SESSION_KEEP)
}

/// Folder names that running jobs use, including the shared folder of a
/// continued job.
pub(crate) fn running_folders(root: &Path, running: &HashSet<String>) -> HashSet<String> {
    let mut all = running.clone();
    for id in running {
        if let Ok(name) = std::fs::read_to_string(root.join(format!("{id}.{REDIRECT}"))) {
            all.insert(name.trim().to_string());
        }
    }
    all
}

/// Drop markers and redirects whose folder is gone.
fn tidy(root: &Path) {
    let Ok(rd) = std::fs::read_dir(root) else { return };
    for e in rd.flatten().filter(|e| e.file_type().is_ok_and(|t| t.is_file())) {
        let path = e.path();
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else { continue };
        let target = if let Some(stem) = name.strip_suffix(&format!(".{SESSION}")) {
            Some(stem.to_string())
        } else if name.ends_with(&format!(".{REDIRECT}")) {
            std::fs::read_to_string(&path).ok().map(|t| t.trim().to_string())
        } else {
            None
        };
        if target.is_some_and(|t| !root.join(t).is_dir()) {
            let _ = std::fs::remove_file(&path);
        }
    }
}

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
    let running = &running_folders(root, running);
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
        // A workspace its agent session can be continued in outlives `keep`
        // by at least a day after the session's last job ended.
        let held = p.file_name().and_then(|n| n.to_str()).is_some_and(|n| session_fresh(root, n, now));
        let expired = !running && !held && now.duration_since(*changed).unwrap_or_default() > keep;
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
    tidy(root);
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

    #[test]
    fn a_fresh_session_keeps_its_workspace_and_a_continued_job_marks_the_shared_one_running() {
        let root = std::env::temp_dir().join(format!("weft-ws-test-{}", weft_proto::new_id()));
        make(&root, "first", 1, Duration::from_secs(48 * 3600));
        make(&root, "other", 1, Duration::from_secs(48 * 3600));
        touch_session(&root.join("first"));
        // Nothing else says "first" is wanted, yet it is held; "other" goes.
        let s = sweep(&root, &HashSet::new(), None, Duration::from_secs(10));
        assert_eq!(s.removed, 1);
        assert!(root.join("first").exists() && !root.join("other").exists());

        // A job "second" continues "first": it resolves there, and while it
        // runs the folder is in use even though no job is named "first".
        link(&root, "second", &root.join("first"));
        assert_eq!(resolve(&root, "second"), Some(root.join("first")));
        std::fs::remove_file(root.join("first.session")).unwrap();
        let running: HashSet<String> = ["second".to_string()].into();
        assert_eq!(sweep(&root, &running, None, Duration::from_secs(10)).removed, 0);

        // Once nothing runs and no session is fresh, it goes, with its markers.
        assert_eq!(sweep(&root, &HashSet::new(), None, Duration::from_secs(10)).removed, 1);
        assert_eq!(resolve(&root, "second"), None);
        assert!(!root.join("second.redirect").exists());
        let _ = std::fs::remove_dir_all(&root);
    }
}
