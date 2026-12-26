use std::path::PathBuf;

use serde_json::{Value, json};
use mito_daemon::{ControlInfo, Daemon, Started, control_path, read_control, start};

fn temp_dir() -> PathBuf {
    let d = std::env::temp_dir().join(format!("mitod-test-{}-{}", std::process::id(), mito_nonce()));
    std::fs::create_dir_all(&d).unwrap();
    d
}

/// The time alone repeats: a Mac's clock moves in microseconds, and tests start together.
fn mito_nonce() -> String {
    static NEXT: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
    let time = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos();
    format!("{time}-{}", NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed))
}

struct Running {
    info: ControlInfo,
    dir: PathBuf,
    stop: tokio::sync::oneshot::Sender<()>,
    task: tokio::task::JoinHandle<()>,
}

async fn boot() -> Running {
    let dir = temp_dir();
    let Started::Daemon(d) = start(dir.clone()).await.unwrap() else { panic!("expected a fresh daemon") };
    let d: Daemon = *d;
    let info = d.info.clone();
    let (stop, rx) = tokio::sync::oneshot::channel::<()>();
    let task = tokio::spawn(async move {
        d.run(async {
            let _ = rx.await;
        })
        .await
        .unwrap();
    });
    Running { info, dir, stop, task }
}

impl Running {
    fn url(&self, route: &str) -> String {
        format!("http://127.0.0.1:{}{route}", self.info.port)
    }
    async fn finish(self) {
        let _ = self.stop.send(());
        self.task.await.unwrap();
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn writes_and_removes_control_json() {
    let r = boot().await;
    let file = read_control(&r.dir).expect("control.json written");
    assert_eq!(file, r.info);
    assert_eq!(file.protocol, 1);
    assert_eq!(file.token.len(), 64);
    assert_eq!(file.pid, std::process::id());
    let path = control_path(&r.dir);
    let dir = r.dir.clone();
    r.stop.send(()).unwrap();
    r.task.await.unwrap();
    assert!(!path.exists(), "control.json is removed on clean shutdown");
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn rejects_missing_or_wrong_tokens_and_foreign_hosts() {
    let r = boot().await;
    let c = reqwest::Client::new();
    let url = r.url("/control/version");

    assert_eq!(c.get(&url).send().await.unwrap().status(), 401);
    assert_eq!(c.get(&url).bearer_auth("nope").send().await.unwrap().status(), 401);
    assert_eq!(c.get(&url).header("Authorization", "Basic abc").send().await.unwrap().status(), 401);

    // A foreign Host (DNS rebinding) is refused even with the right token.
    let res = c.get(&url).bearer_auth(&r.info.token).header("Host", "evil.example").send().await.unwrap();
    assert_eq!(res.status(), 403);
    let body: Value = res.json().await.unwrap();
    assert!(body["error"].is_string());
    // So is a foreign Origin.
    let res = c.get(&url).bearer_auth(&r.info.token).header("Origin", "https://evil.example").send().await.unwrap();
    assert_eq!(res.status(), 403);
    // Loopback names are fine.
    let res = c.get(&url).bearer_auth(&r.info.token).header("Host", format!("localhost:{}", r.info.port)).send().await.unwrap();
    assert_eq!(res.status(), 200);

    r.finish().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn version_and_state_round_trip() {
    let r = boot().await;
    let c = reqwest::Client::new();

    let v: Value = c.get(r.url("/control/version")).bearer_auth(&r.info.token).send().await.unwrap().json().await.unwrap();
    assert_eq!(v, json!({ "version": env!("CARGO_PKG_VERSION"), "protocol": 1 }));

    let s: Value = c.get(r.url("/control/state")).bearer_auth(&r.info.token).send().await.unwrap().json().await.unwrap();
    assert!(s["mode"].is_null());
    assert_eq!(s["sharing"]["paused"], false);
    assert!(s["machine"]["cpu_cores"].as_u64().unwrap() > 0);

    // Pause sharing and read it back, and a restart keeps it (app.json).
    let res = c
        .post(r.url("/control/sharing"))
        .bearer_auth(&r.info.token)
        .json(&json!({ "sharing": { "paused": true, "mem_mb": 512 } }))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), 200);
    let s: Value = res.json().await.unwrap();
    assert_eq!(s["sharing"]["paused"], true);
    let s: Value = c.get(r.url("/control/state")).bearer_auth(&r.info.token).send().await.unwrap().json().await.unwrap();
    assert_eq!(s["sharing"]["mem_mb"], 512);

    // Errors are non-2xx with a message.
    let res = c.post(r.url("/control/api")).bearer_auth(&r.info.token).json(&json!({ "method": "GET", "path": "/api/jobs" })).send().await.unwrap();
    assert!(!res.status().is_success());
    let e: Value = res.json().await.unwrap();
    assert_eq!(e["error"], "not connected to a Mitochondria network");
    let res = c.post(r.url("/control/sharing")).bearer_auth(&r.info.token).body("not json").send().await.unwrap();
    assert_eq!(res.status(), 400);
    assert!(res.json::<Value>().await.unwrap()["error"].is_string());

    r.finish().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_second_daemon_in_the_same_folder_defers() {
    let r = boot().await;
    match start(r.dir.clone()).await.unwrap() {
        Started::AlreadyRunning(info) => assert_eq!(info, r.info),
        Started::Daemon(_) => panic!("a second daemon started"),
    }
    // The running one still owns control.json.
    assert_eq!(read_control(&r.dir).unwrap(), r.info);
    r.finish().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_stale_control_json_is_replaced() {
    let dir = temp_dir();
    let stale = ControlInfo { port: 1, token: "old".into(), pid: 999_999, version: "0".into(), protocol: 1 };
    std::fs::write(control_path(&dir), serde_json::to_string(&stale).unwrap()).unwrap();
    let Started::Daemon(d) = start(dir.clone()).await.unwrap() else { panic!("stale file blocked the start") };
    assert_ne!(d.info.token, "old");
    assert_eq!(read_control(&dir).unwrap(), d.info);
    drop(d);
    let _ = std::fs::remove_dir_all(dir);
}
