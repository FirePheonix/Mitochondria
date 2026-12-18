# Mitochondria desktop app

A Tauri 2 app: one window and a tray icon. It runs a Mitochondria worker in-process, so this computer shares its CPU and memory while the app is open or in the tray, and it either **hosts** the network's coordinator or **joins** one with a one-time code.

## Run it

```sh
cd desktop/src-tauri
cargo run --release
```

No Node or Tauri CLI needed for that: the UI in `desktop/ui` (plain HTML, CSS and JS) is embedded at build time. To make installers (`.msi`, `.dmg`, `.AppImage`, `.deb`):

```sh
npx @tauri-apps/cli@2 build
```

On Linux, install `libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev` first.

## How it fits together

- `src/runtime.rs`: the worker, the hosted coordinator, and settings in `app.json` in the app's data folder (`%APPDATA%\dev.mito.desktop` on Windows).
- `src/main.rs`: window, tray (open, pause sharing, quit), single instance, start at sign-in, and the commands the UI calls. The UI reaches the coordinator's API only through the `api` command, so it never holds a token.
- **Host**: a coordinator on port 7070 (or a free port), LAN discovery, and a worker using the admin token.
- **Join**: a "Laptop with the Mitochondria app" code gives two tokens: a client token for the UI and a worker token for the worker. Other code kinds also work (a worker code only shares; an admin code does everything).
- Closing the window keeps Mitochondria sharing from the tray; **Quit** in the tray stops it.
- Debug builds only: JavaScript written to `dev-eval.js` in the data folder runs in the window, for scripted screenshots.

This is its own Cargo workspace, because Tauri needs system WebView libraries that the core crates and their CI do not.
