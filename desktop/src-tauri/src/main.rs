//! Mitochondria desktop app.
//!
//! One window and a tray icon. The app runs a Mitochondria worker in-process, so this
//! computer shares its CPU and memory while the app is open (or in the tray),
//! and it either hosts the network's coordinator itself ("Run Mitochondria here") or
//! joins someone else's with a one-time code. The UI talks to the
//! coordinator's HTTP API through the `api` command, so it needs no CORS and
//! never sees a token.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]


use std::sync::Arc;

use serde_json::Value;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, State, WindowEvent, Wry};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use mito_worker::Sharing;

use mito_runtime::{Runtime, Snapshot};

type Shared = Arc<Runtime>;

/// The tray's "Pause sharing" item, kept in step with the window's toggle.
struct TrayPause(CheckMenuItem<Wry>);

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

/// Open a page of Mitochondria's own repository (downloads, docs) in the browser.
/// Nothing else: the window must not become a way to launch arbitrary URLs.
const REPO: &str = "https://github.com/FirePheonix/agent-distib-compute";

fn allowed_url(url: &str) -> bool {
    let ok = url == REPO || url.strip_prefix(REPO).is_some_and(|rest| rest.starts_with('/'));
    if !ok || url.chars().any(|c| c.is_whitespace() || c.is_control() || matches!(c, '"' | '&' | '^' | '\\' | '<' | '>' | '|' | '`')) {
        return false;
    }
    let rest = url[REPO.len()..].to_ascii_lowercase();
    !(rest.contains("..") || rest.contains("%2e") || rest.contains("%2f") || rest.contains("%5c") || rest.contains("//"))
}

#[tauri::command]
fn open_url(url: String) -> Result<(), String> {
    if !allowed_url(&url) {
        return Err("only links to Mitochondria's repository can be opened".into());
    }
    #[cfg(windows)]
    let mut cmd = {
        use std::os::windows::process::CommandExt;
        let mut c = std::process::Command::new("rundll32");
        c.args(["url.dll,FileProtocolHandler", &url]).creation_flags(0x0800_0000);
        c
    };
    #[cfg(target_os = "macos")]
    let mut cmd = {
        let mut c = std::process::Command::new("open");
        c.arg(&url);
        c
    };
    #[cfg(all(unix, not(target_os = "macos")))]
    let mut cmd = {
        let mut c = std::process::Command::new("xdg-open");
        c.arg(&url);
        c
    };
    cmd.spawn().map(|_| ()).map_err(err)
}

#[tauri::command]
async fn state(rt: State<'_, Shared>) -> Result<Snapshot, String> {
    Ok(rt.snapshot().await)
}

#[tauri::command]
async fn host_here(rt: State<'_, Shared>, name: Option<String>) -> Result<Snapshot, String> {
    rt.host(name).await.map_err(err)?;
    Ok(rt.snapshot().await)
}

#[tauri::command]
async fn join(rt: State<'_, Shared>, address: String, code: String, name: Option<String>) -> Result<Snapshot, String> {
    rt.join(&address, &code, name).await.map_err(err)?;
    Ok(rt.snapshot().await)
}

#[tauri::command]
async fn leave(rt: State<'_, Shared>) -> Result<Snapshot, String> {
    rt.leave().await.map_err(err)?;
    Ok(rt.snapshot().await)
}

#[tauri::command]
async fn set_sharing(app: AppHandle, rt: State<'_, Shared>, sharing: Sharing) -> Result<Snapshot, String> {
    let paused = sharing.paused;
    rt.set_sharing(sharing).await.map_err(err)?;
    if let Some(t) = app.try_state::<TrayPause>() {
        let _ = t.0.set_checked(paused);
    }
    Ok(rt.snapshot().await)
}

/// Call the coordinator's API: `method` GET/POST/DELETE, `path` like `/api/jobs`.
#[tauri::command]
async fn api(rt: State<'_, Shared>, method: String, path: String, body: Option<Value>) -> Result<Value, String> {
    rt.api(&method, &path, body).await.map_err(err)
}

#[tauri::command]
fn autostart_get(app: AppHandle) -> bool {
    app.autolaunch().is_enabled().unwrap_or(false)
}

#[tauri::command]
fn autostart_set(app: AppHandle, enabled: bool) -> Result<bool, String> {
    let m = app.autolaunch();
    if enabled { m.enable() } else { m.disable() }.map_err(err)?;
    Ok(m.is_enabled().unwrap_or(false))
}

fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

fn build_tray(app: &AppHandle, rt: Shared) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Open Mitochondria", true, None::<&str>)?;
    let pause = CheckMenuItem::with_id(app, "pause", "Pause sharing", true, false, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit Mitochondria", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &pause, &PredefinedMenuItem::separator(app)?, &quit])?;
    app.manage(TrayPause(pause.clone()));

    let mut tray = TrayIconBuilder::with_id("mito")
        .tooltip("Mitochondria")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(move |app, event| match event.id().as_ref() {
            "open" => show_main(app),
            "pause" => {
                let rt = rt.clone();
                let app = app.clone();
                tauri::async_runtime::spawn(async move {
                    let mut s = rt.snapshot().await.sharing;
                    s.paused = !s.paused;
                    let paused = s.paused;
                    let _ = rt.set_sharing(s).await;
                    if let Some(t) = app.try_state::<TrayPause>() {
                        let _ = t.0.set_checked(paused);
                    }
                });
            }
            "quit" => {
                let rt = rt.clone();
                let app = app.clone();
                tauri::async_runtime::spawn(async move {
                    rt.shutdown().await;
                    app.exit(0);
                });
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

/// Debug builds only: run JavaScript dropped into `dev-eval.js` in the app's
/// data folder, so the UI can be driven and screenshotted without a mouse.
#[cfg(debug_assertions)]
fn dev_eval_hook(app: AppHandle) {
    let Ok(dir) = app.path().app_data_dir() else { return };
    std::thread::spawn(move || {
        let file = dir.join("dev-eval.js");
        loop {
            std::thread::sleep(std::time::Duration::from_millis(400));
            if let Ok(js) = std::fs::read_to_string(&file) {
                let _ = std::fs::remove_file(&file);
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.eval(&js);
                }
            }
        }
    });
}

fn main() {
    tracing_subscriber::fmt()
        .with_env_filter(tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()))
        .init();
    let start_hidden = std::env::args().any(|a| a == "--hidden");

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show_main(app)))
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, Some(vec!["--hidden"])))
        .setup(move |app| {
            let dir = app.path().app_data_dir()?;
            let rt: Shared = Arc::new(Runtime::new(dir));
            app.manage(rt.clone());
            if let Err(e) = build_tray(app.handle(), rt.clone()) {
                tracing::warn!(error = %e, "could not create the tray icon; continuing without it");
            }
            // Pick up where we left off: host or rejoin, and share again.
            let paused = {
                let rt = rt.clone();
                tauri::async_runtime::block_on(async move { rt.resume().await })
            };
            if let Some(t) = app.try_state::<TrayPause>() {
                let _ = t.0.set_checked(paused);
            }
            if !start_hidden {
                show_main(app.handle());
            }
            #[cfg(debug_assertions)]
            dev_eval_hook(app.handle().clone());
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing the window keeps Mitochondria sharing from the tray.
            if let WindowEvent::CloseRequested { api, .. } = event
                && window.label() == "main"
            {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .invoke_handler(tauri::generate_handler![
            open_url,
            state,
            host_here,
            join,
            leave,
            set_sharing,
            api,
            autostart_get,
            autostart_set
        ])
        .run(tauri::generate_context!())
        .expect("error while running Mitochondria");
}

#[cfg(test)]
mod tests {
    use super::allowed_url;

    #[test]
    fn only_repo_links_open() {
        let r = "https://github.com/FirePheonix/agent-distib-compute";
        assert!(allowed_url(r));
        assert!(allowed_url(&format!("{r}/releases/latest")));
        assert!(allowed_url(&format!("{r}/blob/main/a.md#x")));
        assert!(!allowed_url(&format!("{r}-evil")));
        assert!(!allowed_url(&format!("{r}/../../other/repo")));
        assert!(!allowed_url(&format!("{r}/%2e%2E/x")));
        assert!(!allowed_url(&format!("{r}/%2F")));
        assert!(!allowed_url(&format!("{r}/a\\b")));
        assert!(!allowed_url(&format!("{r}//x")));
        assert!(!allowed_url("file:///c:/x"));
    }
}
