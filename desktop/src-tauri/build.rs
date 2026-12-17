use std::path::Path;

fn main() {
    // The UI shares some scripts with the web dashboard (they live in /shared at
    // the repository root); copy them next to the UI before it is embedded.
    let src = Path::new("../../shared");
    let dst = Path::new("../ui/shared");
    println!("cargo:rerun-if-changed=../../shared");
    if let Ok(entries) = std::fs::read_dir(src) {
        let _ = std::fs::create_dir_all(dst);
        for e in entries.flatten() {
            let p = e.path();
            let ext = p.extension().and_then(|x| x.to_str()).unwrap_or("");
            let is_test = p.file_name().and_then(|n| n.to_str()).is_some_and(|n| n.contains(".test."));
            if matches!(ext, "js" | "css") && !is_test {
                let _ = std::fs::copy(&p, dst.join(e.file_name()));
            }
        }
    }
    tauri_build::build()
}
