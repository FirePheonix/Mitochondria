//! `mitod`: hosts the Mitochondria runtime (worker, optional coordinator) and serves
//! a small control API on 127.0.0.1 so the desktop app can drive it.
//!
//! The API port and a random token are written to `<data-dir>/control.json`.
//! Every request needs `Authorization: Bearer <token>` and a loopback `Host`.

pub mod control;
pub mod service;

use std::path::{Path, PathBuf};
use std::sync::Arc;

use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};

/// Version of the control API. The desktop app refuses a daemon that speaks another one.
pub const PROTOCOL: u32 = 1;

pub const APP_ID: &str = "dev.mito.desktop";
/// The app's id when it was still called Weft; its folder is moved over once.
const LEGACY_APP_ID: &str = "dev.weft.desktop";

/// The folder shared with the desktop app. `MITO_DATA_DIR` overrides it.
pub fn data_dir() -> PathBuf {
    if let Some(d) = std::env::var_os("MITO_DATA_DIR").filter(|d| !d.is_empty()) {
        return PathBuf::from(d);
    }
    let base = app_root();
    mito_proto::adopt_legacy(&base.join(LEGACY_APP_ID), base.join(APP_ID))
}

/// The per-user folder the app's data folder sits in, on each platform.
fn app_root() -> PathBuf {
    let home = || std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).map(PathBuf::from).unwrap_or_default();
    if cfg!(windows) {
        std::env::var_os("APPDATA").map(PathBuf::from).unwrap_or_else(|| home().join("AppData").join("Roaming"))
    } else if cfg!(target_os = "macos") {
        home().join("Library").join("Application Support")
    } else {
        std::env::var_os("XDG_DATA_HOME").filter(|d| !d.is_empty()).map(PathBuf::from).unwrap_or_else(|| home().join(".local").join("share"))
    }
}

/// What `control.json` holds.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct ControlInfo {
    pub port: u16,
    pub token: String,
    pub pid: u32,
    pub version: String,
    pub protocol: u32,
}

pub fn control_path(dir: &Path) -> PathBuf {
    dir.join("control.json")
}

pub fn read_control(dir: &Path) -> Option<ControlInfo> {
    serde_json::from_str(&std::fs::read_to_string(control_path(dir)).ok()?).ok()
}

/// Does a daemon that owns this `control.json` answer on its port?
pub async fn is_alive(info: &ControlInfo) -> bool {
    let Ok(client) = reqwest::Client::builder().timeout(std::time::Duration::from_millis(1500)).build() else { return false };
    match client.get(format!("http://127.0.0.1:{}/control/version", info.port)).bearer_auth(&info.token).send().await {
        Ok(r) => r.status().is_success(),
        Err(_) => false,
    }
}

fn new_token() -> Result<String> {
    let mut b = [0u8; 32];
    getrandom::fill(&mut b).map_err(|e| anyhow::anyhow!("no random numbers: {e}"))?;
    Ok(b.iter().map(|x| format!("{x:02x}")).collect())
}

/// A running daemon: its bound port, token and the future that serves it.
pub struct Daemon {
    pub info: ControlInfo,
    dir: PathBuf,
    runtime: Arc<mito_runtime::Runtime>,
    serve: std::pin::Pin<Box<dyn Future<Output = std::io::Result<()>> + Send>>,
    stop: tokio::sync::watch::Sender<bool>,
}

/// Why `start` did not produce a daemon.
pub enum Started {
    Daemon(Box<Daemon>),
    /// Another daemon already owns this data directory.
    AlreadyRunning(ControlInfo),
}

/// Bind, write `control.json`, resume the saved runtime and get ready to serve.
pub async fn start(dir: PathBuf) -> Result<Started> {
    std::fs::create_dir_all(&dir).with_context(|| format!("could not create {}", dir.display()))?;
    if let Some(old) = read_control(&dir)
        && is_alive(&old).await
    {
        return Ok(Started::AlreadyRunning(old));
    }
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", 0)).await?;
    let port = listener.local_addr()?.port();
    let info = ControlInfo { port, token: new_token()?, pid: std::process::id(), version: env!("CARGO_PKG_VERSION").to_string(), protocol: PROTOCOL };
    // Written before the runtime resumes, so the desktop app can attach while a slow resume runs.
    mito_runtime::write_private(&control_path(&dir), &serde_json::to_string_pretty(&info)?)
        .context("could not write control.json")?;
    let runtime = Arc::new(mito_runtime::Runtime::new(dir.clone()));
    let app = control::router(control::AppState::new(runtime.clone(), info.clone()));
    let (stop, mut stop_rx) = tokio::sync::watch::channel(false);
    let serve = Box::pin(async move {
        axum::serve(listener, app)
            .with_graceful_shutdown(async move {
                let _ = stop_rx.wait_for(|s| *s).await;
            })
            .await
    });
    Ok(Started::Daemon(Box::new(Daemon { info, dir, runtime, serve, stop })))
}

impl Daemon {
    /// Serve until `shutdown` completes, then stop the runtime and remove `control.json`.
    pub async fn run(self, shutdown: impl Future<Output = ()>) -> Result<()> {
        let Daemon { info, dir, runtime, serve, stop } = self;
        let rt = runtime.clone();
        tokio::spawn(async move {
            rt.resume().await;
        });
        let mut serve = serve;
        let res = tokio::select! {
            r = &mut serve => r,
            () = shutdown => {
                let _ = stop.send(true);
                // Let in-flight requests finish, but not forever.
                let _ = tokio::time::timeout(std::time::Duration::from_secs(5), &mut serve).await;
                Ok(())
            }
        };
        runtime.shutdown().await;
        // Only remove the file if it is still ours.
        if read_control(&dir).is_some_and(|c| c.token == info.token) {
            let _ = std::fs::remove_file(control_path(&dir));
        }
        res.map_err(Into::into)
    }
}
