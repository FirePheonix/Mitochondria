// The UI (desktop/ui) is built with Vite into desktop/ui/dist before the Tauri
// build; run `npm ci && npm run build` there first. It imports the repository's
// `shared/` modules (Loom, terminal, memory bar) straight from source.
fn main() {
    println!("cargo:rerun-if-changed=../ui/dist");
    tauri_build::build()
}
