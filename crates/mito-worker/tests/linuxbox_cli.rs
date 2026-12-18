//! `mito-worker box …` as the Android app uses it: install a downloaded
//! archive, ask about it, remove it.

use std::path::{Path, PathBuf};
use std::process::Command;

use sha2::{Digest, Sha256};

fn scratch() -> PathBuf {
    let d = std::env::temp_dir().join(format!("mito-box-cli-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&d).unwrap();
    d
}

fn archive(path: &Path) -> String {
    let gz = flate2::write::GzEncoder::new(std::fs::File::create(path).unwrap(), flate2::Compression::fast());
    let mut b = tar::Builder::new(gz);
    let body = b"NAME=Ubuntu\n";
    let mut h = tar::Header::new_gnu();
    h.set_size(body.len() as u64);
    h.set_mode(0o644);
    b.append_data(&mut h, "./etc/os-release", &body[..]).unwrap();
    b.into_inner().unwrap().finish().unwrap();
    Sha256::digest(std::fs::read(path).unwrap()).iter().map(|b| format!("{b:02x}")).collect()
}

fn worker(args: &[&str]) -> (bool, String, String) {
    let out = Command::new(env!("CARGO_BIN_EXE_mito-worker")).args(args).output().unwrap();
    (out.status.success(), String::from_utf8_lossy(&out.stdout).into_owned(), String::from_utf8_lossy(&out.stderr).into_owned())
}

#[test]
fn install_status_and_remove() {
    let d = scratch();
    let (tgz, dir, proot) = (d.join("root.tar.gz"), d.join("box"), d.join("proot"));
    let sha = archive(&tgz);
    std::fs::write(&proot, "").unwrap();
    let (tgz_s, dir_s, proot_s) = (tgz.to_str().unwrap(), dir.to_str().unwrap(), proot.to_str().unwrap());

    // Wrong hash: refused, nothing left behind.
    let (ok, _, err) = worker(&["box", "install", "--archive", tgz_s, "--sha256", &"0".repeat(64), "--dir", dir_s]);
    assert!(!ok && err.contains("corrupt"), "{err}");
    let (_, out, _) = worker(&["box", "status", "--dir", dir_s, "--proot", proot_s]);
    assert!(out.contains("installed false"), "{out}");

    let (ok, out, err) = worker(&["box", "install", "--archive", tgz_s, "--sha256", &sha, "--dir", dir_s]);
    assert!(ok, "{err}");
    assert!(out.starts_with("verifying") && out.trim_end().ends_with("done 1") || out.contains("done"), "{out}");
    let (_, out, _) = worker(&["box", "status", "--dir", dir_s, "--proot", proot_s]);
    assert!(out.contains("installed true") && out.contains("size_mb 0"), "{out}");
    assert!(dir.join("rootfs/etc/os-release").is_file());

    let (ok, out, _) = worker(&["box", "remove", "--dir", dir_s]);
    assert!(ok && out.contains("removed"));
    assert!(!dir.exists());
    let (_, out, _) = worker(&["box", "status", "--dir", dir_s, "--proot", proot_s]);
    assert!(out.contains("installed false"), "{out}");
    std::fs::remove_dir_all(d).unwrap();
}
