use std::{fs, path::Path};

// The Loom view is plain JS and CSS shared with the web dashboard and the phone
// app, so its one source of truth is the repository's `shared/` folder. Copy
// it next to the desktop UI (git-ignored) so the app bundles it unchanged.
fn sync_shared() {
    let from = Path::new("../../shared");
    let to = Path::new("../ui/shared");
    println!("cargo:rerun-if-changed=../../shared");
    if !from.is_dir() {
        return;
    }
    fs::create_dir_all(to).expect("create desktop/ui/shared");
    for entry in fs::read_dir(from).expect("read shared/").flatten() {
        let path = entry.path();
        let name = entry.file_name();
        let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("");
        // Runtime files only: tests and fixtures stay out of the app.
        let is_test = name.to_string_lossy().contains(".test.");
        if path.is_file() && matches!(ext, "js" | "css") && !is_test {
            fs::copy(&path, to.join(&name)).expect("copy shared file");
        } else if path.is_dir() && name == "vendor" {
            copy_dir(&path, &to.join(&name));
        }
    }
}

fn copy_dir(from: &Path, to: &Path) {
    fs::create_dir_all(to).expect("create dir");
    for entry in fs::read_dir(from).expect("read dir").flatten() {
        let (p, t) = (entry.path(), to.join(entry.file_name()));
        if p.is_dir() {
            copy_dir(&p, &t);
        } else {
            fs::copy(&p, &t).expect("copy file");
        }
    }
}

fn main() {
    sync_shared();
    tauri_build::build()
}
