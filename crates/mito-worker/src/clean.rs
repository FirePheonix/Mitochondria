//! Measuring and clearing what Mitochondria keeps on a device: finished job folders,
//! left-over change snapshots, and the Linux box's package caches and `/tmp`.
//!
//! Safe by construction:
//! - a running job's workspace and snapshot are never touched;
//! - the box is left alone while a job runs in it (reported as "in use");
//! - nothing is followed through a symlink, in or out of the box;
//! - things the owner installed into the box (`/root/.local`, `/usr`...) are
//!   not caches and are never listed here.

use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

pub use mito_proto::{CleanItem, CleanKind, CleanReport};

use crate::linuxbox::crosses_symlink;
use crate::{changes, workspaces};

const MB: u64 = 1024 * 1024;

/// A file in the data directory where the running worker lists its jobs, so
/// `mito-worker clean` run from outside (the phone app) knows what is in use.
const RUNNING_FILE: &str = "running";

/// Record which jobs run now (and whether one runs in the Linux box).
pub fn write_running(data_dir: &Path, ids: &[String], box_busy: bool) {
    let mut s = String::new();
    if box_busy {
        s.push_str("#box\n");
    }
    for id in ids {
        s.push_str(id);
        s.push('\n');
    }
    let _ = fs::write(data_dir.join(RUNNING_FILE), s);
}

/// What `write_running` last recorded: (job ids, a box job runs).
pub fn read_running(data_dir: &Path) -> (HashSet<String>, bool) {
    let text = fs::read_to_string(data_dir.join(RUNNING_FILE)).unwrap_or_default();
    let busy = text.lines().any(|l| l == "#box");
    (text.lines().filter(|l| !l.is_empty() && !l.starts_with('#')).map(String::from).collect(), busy)
}

/// What is there to clear. Box rows appear only when `box_root` (the box's
/// `rootfs/`) exists.
pub fn measure(data_dir: &Path, box_root: Option<&Path>, running: &HashSet<String>, box_busy: bool) -> Vec<CleanItem> {
    let mut items = vec![
        CleanItem { kind: CleanKind::Workspaces, mb: folders_bytes(&data_dir.join("workspaces"), running) / MB, in_use: false },
        CleanItem { kind: CleanKind::Snapshots, mb: folders_bytes(&changes::snapshots_dir(data_dir), running) / MB, in_use: false },
    ];
    if let Some(root) = box_root.filter(|r| r.is_dir()) {
        for kind in [CleanKind::BoxPackages, CleanKind::BoxTmp] {
            let bytes: u64 = box_targets(root, kind).iter().map(|p| tree_bytes(p)).sum();
            items.push(CleanItem { kind, mb: bytes / MB, in_use: box_busy });
        }
    }
    items
}

/// A folder that changed more recently than this is left alone: the running
/// set is a snapshot, and a job that starts just after it must not lose its
/// brand-new workspace.
pub const MIN_AGE: Duration = Duration::from_secs(10);

/// Clear the given kinds (or, with `dry_run`, only say what would be freed).
pub fn clean(
    data_dir: &Path,
    box_root: Option<&Path>,
    running: &HashSet<String>,
    box_busy: bool,
    kinds: &[CleanKind],
    dry_run: bool,
) -> CleanReport {
    clean_older_than(data_dir, box_root, running, box_busy, kinds, dry_run, MIN_AGE)
}

fn clean_older_than(
    data_dir: &Path,
    box_root: Option<&Path>,
    running: &HashSet<String>,
    box_busy: bool,
    kinds: &[CleanKind],
    dry_run: bool,
    min_age: Duration,
) -> CleanReport {
    let mut report = CleanReport::default();
    let mut seen = HashSet::new();
    for &kind in kinds.iter().filter(|k| seen.insert(**k)) {
        match kind {
            CleanKind::Workspaces | CleanKind::Snapshots => {
                let root = if kind == CleanKind::Workspaces {
                    data_dir.join("workspaces")
                } else {
                    changes::snapshots_dir(data_dir)
                };
                if dry_run {
                    report.freed_mb += folders_bytes(&root, running) / MB;
                } else {
                    report.freed_mb += workspaces::sweep(&root, running, None, min_age).freed_mb;
                }
            }
            CleanKind::BoxPackages | CleanKind::BoxTmp => {
                let Some(root) = box_root.filter(|r| r.is_dir()) else { continue };
                if box_busy {
                    report.skipped.push(format!("{}: in use (a job is running in the Linux box)", kind.as_str()));
                    continue;
                }
                let mut bytes = 0u64;
                for path in box_targets(root, kind) {
                    bytes += if dry_run { tree_bytes(&path) } else { remove_tree(&path) };
                }
                report.freed_mb += bytes / MB;
            }
        }
    }
    report
}

/// Bytes in the job folders of `root` that no running job owns.
fn folders_bytes(root: &Path, running: &HashSet<String>) -> u64 {
    let Ok(rd) = fs::read_dir(root) else { return 0 };
    let running = &workspaces::running_folders(root, running);
    let now = std::time::SystemTime::now();
    rd.flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
        // A workspace an agent session can still be continued in is not offered for cleaning.
        .filter(|e| {
            e.file_name().to_str().is_some_and(|n| crate::exec::valid_job_id(n) && !running.contains(n) && !workspaces::session_fresh(root, n, now))
        })
        .map(|e| workspaces::dir_size(&e.path()).0)
        .sum()
}

/// The paths inside the box (`root` is its rootfs) that hold this kind of
/// cache. Directories reached through a symlink are not listed.
fn box_targets(root: &Path, kind: CleanKind) -> Vec<PathBuf> {
    // The entries of `rel` (a directory), for those passing `keep`.
    let children = |rel: &str, keep: &dyn Fn(&str) -> bool| -> Vec<PathBuf> {
        let dir = root.join(rel);
        if crosses_symlink(root, &dir) {
            return Vec::new();
        }
        let Ok(rd) = fs::read_dir(&dir) else { return Vec::new() };
        rd.flatten().filter(|e| e.file_name().to_str().is_some_and(keep)).map(|e| e.path()).collect()
    };
    let single = |rel: &str| {
        let p = root.join(rel);
        if crosses_symlink(root, &p) { None } else { Some(p) }
    };
    match kind {
        CleanKind::BoxPackages => {
            let mut v = children("var/cache/apt/archives", &|n| n.ends_with(".deb"));
            v.extend(children("var/lib/apt/lists", &|n| n != "lock" && n != "partial"));
            v.extend(single("root/.npm/_cacache"));
            v.extend(single("root/.cache/pip"));
            v
        }
        CleanKind::BoxTmp => children("tmp", &|_| true),
        _ => Vec::new(),
    }
}

/// Size of a file or tree, counting a symlink as itself and never following it.
fn tree_bytes(path: &Path) -> u64 {
    let Ok(meta) = fs::symlink_metadata(path) else { return 0 };
    if meta.is_file() {
        return meta.len();
    }
    if !meta.is_dir() {
        return 0;
    }
    let Ok(rd) = fs::read_dir(path) else { return 0 };
    rd.flatten().map(|e| tree_bytes(&e.path())).sum()
}

/// Delete a file, symlink or tree without following links; returns the bytes
/// that went. A symlink is unlinked, its target is left alone.
fn remove_tree(path: &Path) -> u64 {
    let bytes = tree_bytes(path);
    let Ok(meta) = fs::symlink_metadata(path) else { return 0 };
    let gone = if meta.is_dir() { fs::remove_dir_all(path).is_ok() } else { fs::remove_file(path).is_ok() };
    if gone || !path.exists() { bytes } else { 0 }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp() -> PathBuf {
        let d = std::env::temp_dir().join(format!("mito-clean-test-{}", mito_proto::new_id()));
        fs::create_dir_all(&d).unwrap();
        d
    }

    fn file(path: &Path, mb: usize) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, vec![1u8; mb * MB as usize]).unwrap();
    }

    fn mb_of(items: &[CleanItem], kind: CleanKind) -> u64 {
        items.iter().find(|i| i.kind == kind).unwrap().mb
    }

    /// A data dir with a finished and a running job, and a box with caches.
    fn world() -> (PathBuf, PathBuf) {
        let data = tmp();
        file(&data.join("workspaces/done1/f.bin"), 2);
        file(&data.join("workspaces/live1/f.bin"), 3);
        file(&data.join("snapshots/old1/f.bin"), 1);
        file(&data.join("snapshots/live1/f.bin"), 1);
        let root = data.join("box/rootfs");
        file(&root.join("var/cache/apt/archives/a.deb"), 2);
        file(&root.join("var/cache/apt/archives/lock"), 0);
        file(&root.join("var/lib/apt/lists/deb_Packages"), 1);
        file(&root.join("var/lib/apt/lists/lock"), 0);
        file(&root.join("var/lib/apt/lists/partial/p"), 1);
        file(&root.join("root/.npm/_cacache/x"), 1);
        file(&root.join("root/.cache/pip/y"), 1);
        file(&root.join("root/.local/bin/claude"), 4);
        file(&root.join("tmp/t.bin"), 2);
        (data, root)
    }

    fn running() -> HashSet<String> {
        ["live1".to_string()].into()
    }

    #[test]
    fn finished_workspaces_go_running_ones_stay() {
        let (data, root) = world();
        let items = measure(&data, Some(&root), &running(), false);
        assert_eq!(mb_of(&items, CleanKind::Workspaces), 2);
        assert_eq!(mb_of(&items, CleanKind::Snapshots), 1);
        let r = clean_older_than(&data, Some(&root), &running(), false, &[CleanKind::Workspaces, CleanKind::Snapshots], false, Duration::ZERO);
        assert_eq!(r.freed_mb, 3);
        assert!(!data.join("workspaces/done1").exists() && !data.join("snapshots/old1").exists());
        assert!(data.join("workspaces/live1/f.bin").exists() && data.join("snapshots/live1/f.bin").exists());

        // The box was not asked for, so it is as it was; and installed tools
        // are never cache.
        let r = clean_older_than(&data, Some(&root), &running(), false, &CleanKind::ALL, false, Duration::ZERO);
        assert!(root.join("root/.local/bin/claude").exists());
        assert!(!root.join("var/cache/apt/archives/a.deb").exists() && !root.join("root/.npm/_cacache").exists());
        assert!(!root.join("root/.cache/pip").exists() && !root.join("tmp/t.bin").exists());
        // apt's lock files and partial/ stay.
        assert!(root.join("var/lib/apt/lists/lock").exists() && root.join("var/lib/apt/lists/partial/p").exists());
        assert!(!root.join("var/lib/apt/lists/deb_Packages").exists());
        assert_eq!(r.freed_mb, 2 + 1 + 1 + 1 + 2);
        let _ = fs::remove_dir_all(&data);
    }

    #[test]
    fn a_workspace_with_a_fresh_agent_session_is_kept_even_when_asked_to_clean() {
        let (data, _root) = world();
        workspaces::touch_session(&data.join("workspaces/done1"));
        let items = measure(&data, None, &running(), false);
        assert_eq!(mb_of(&items, CleanKind::Workspaces), 0);
        let r = clean_older_than(&data, None, &running(), false, &[CleanKind::Workspaces], false, Duration::ZERO);
        assert_eq!(r.freed_mb, 0);
        assert!(data.join("workspaces/done1/f.bin").exists());
        let _ = fs::remove_dir_all(&data);
    }

    #[test]
    fn a_folder_that_just_appeared_is_left_alone() {
        // A job that starts after the running set was taken has a fresh
        // workspace: the default clean must not take it.
        let (data, root) = world();
        let r = clean(&data, Some(&root), &HashSet::new(), false, &[CleanKind::Workspaces], false);
        assert_eq!(r.freed_mb, 0);
        assert!(data.join("workspaces/done1").exists() && data.join("workspaces/live1").exists());
        let _ = fs::remove_dir_all(&data);
    }

    #[test]
    fn box_caches_are_skipped_while_a_box_job_runs() {
        let (data, root) = world();
        let items = measure(&data, Some(&root), &running(), true);
        assert!(items.iter().filter(|i| matches!(i.kind, CleanKind::BoxPackages | CleanKind::BoxTmp)).all(|i| i.in_use));
        let r = clean_older_than(&data, Some(&root), &running(), true, &CleanKind::ALL, false, Duration::ZERO);
        assert_eq!(r.skipped.len(), 2, "{:?}", r.skipped);
        assert!(r.skipped[0].contains("in use"));
        assert!(root.join("tmp/t.bin").exists() && root.join("root/.npm/_cacache/x").exists());
        // The folders were still cleared.
        assert!(!data.join("workspaces/done1").exists());
        assert_eq!(r.freed_mb, 3);
        let _ = fs::remove_dir_all(&data);
    }

    #[cfg(unix)]
    #[test]
    fn a_symlink_out_of_the_box_is_never_followed() {
        let (data, root) = world();
        let outside = tmp();
        file(&outside.join("precious.txt"), 1);
        file(&outside.join("sub/keep.txt"), 1);
        fs::remove_dir_all(root.join("root/.npm/_cacache")).unwrap();
        std::os::unix::fs::symlink(&outside, root.join("root/.npm/_cacache")).unwrap();
        // A whole directory that is a link, and a link inside a cleared one.
        fs::remove_dir_all(root.join("tmp")).unwrap();
        std::os::unix::fs::symlink(&outside, root.join("tmp")).unwrap();
        std::os::unix::fs::symlink(&outside, root.join("var/cache/apt/archives/evil.deb")).unwrap();
        std::os::unix::fs::symlink(&outside, root.join("root/.cache/pip/link")).unwrap();

        let items = measure(&data, Some(&root), &running(), false);
        assert!(mb_of(&items, CleanKind::BoxTmp) == 0);
        clean(&data, Some(&root), &running(), false, &CleanKind::ALL, false);
        assert!(outside.join("precious.txt").exists() && outside.join("sub/keep.txt").exists());
        assert!(fs::symlink_metadata(root.join("tmp")).unwrap().file_type().is_symlink());
        let _ = fs::remove_dir_all(&data);
        let _ = fs::remove_dir_all(&outside);
    }

    #[test]
    fn dry_run_measures_without_deleting() {
        let (data, root) = world();
        let r = clean(&data, Some(&root), &running(), false, &CleanKind::ALL, true);
        assert_eq!(r.freed_mb, 2 + 1 + 2 + 1 + 1 + 1 + 2);
        assert!(data.join("workspaces/done1/f.bin").exists() && data.join("snapshots/old1/f.bin").exists());
        assert!(root.join("var/cache/apt/archives/a.deb").exists() && root.join("tmp/t.bin").exists());
        let _ = fs::remove_dir_all(&data);
    }

    #[test]
    fn the_running_file_round_trips() {
        let d = tmp();
        assert_eq!(read_running(&d), (HashSet::new(), false));
        write_running(&d, &["a".into(), "b".into()], true);
        let (ids, busy) = read_running(&d);
        assert!(busy && ids.len() == 2 && ids.contains("a"));
        let _ = fs::remove_dir_all(&d);
    }
}
