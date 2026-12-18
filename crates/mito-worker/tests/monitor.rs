//! Monitoring end to end: a real coordinator and worker, history and stats
//! filling in over HTTP, Prometheus output, alert settings access control,
//! and a failing job delivering a webhook to a local test server.

use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde_json::{Value, json};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use mito_coordinator::{Config, spawn_local};
use mito_proto::{JobKind, JobSpec, JobState, Role};
use mito_worker::telemetry::{Policy, Simulation};
use mito_worker::WorkerConfig;

const TOKEN: &str = "test-token-0123456789";

/// A tiny HTTP server that records request bodies and answers 200.
async fn hook_server() -> (String, Arc<Mutex<Vec<String>>>) {
    let l = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}/hook", l.local_addr().unwrap());
    let got = Arc::new(Mutex::new(vec![]));
    let sink = got.clone();
    tokio::spawn(async move {
        loop {
            let Ok((mut s, _)) = l.accept().await else { return };
            let sink = sink.clone();
            tokio::spawn(async move {
                let mut buf = Vec::new();
                let mut chunk = [0u8; 4096];
                loop {
                    let Ok(n) = s.read(&mut chunk).await else { return };
                    if n == 0 {
                        return;
                    }
                    buf.extend_from_slice(&chunk[..n]);
                    let text = String::from_utf8_lossy(&buf).to_string();
                    if let Some(i) = text.find("\r\n\r\n") {
                        let len = text[..i]
                            .lines()
                            .find_map(|l| l.to_ascii_lowercase().strip_prefix("content-length:").map(|v| v.trim().parse::<usize>().unwrap_or(0)))
                            .unwrap_or(0);
                        if buf.len() >= i + 4 + len {
                            sink.lock().unwrap().push(text[i + 4..].to_string());
                            let _ = s.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").await;
                            return;
                        }
                    }
                }
            });
        }
    });
    (url, got)
}

async fn wait(what: &str, secs: u64, mut ok: impl FnMut() -> bool) {
    let end = Instant::now() + Duration::from_secs(secs);
    while !ok() {
        assert!(Instant::now() < end, "timed out waiting for {what}");
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn history_stats_metrics_and_failure_webhook() {
    let config = Config { admin_token: Some(TOKEN.into()), heartbeat_ms: 300, ..Config::default() };
    let (c, url) = spawn_local(config).await.unwrap();
    let http = reqwest::Client::new();
    let get = |path: &str, token: Option<&str>| {
        let mut r = http.get(format!("{url}{path}"));
        if let Some(t) = token {
            r = r.bearer_auth(t);
        }
        r.send()
    };

    // Access control: tokens are required; only admins change alerts.
    assert_eq!(get("/api/stats", None).await.unwrap().status(), 401);
    let (code, _) = c.new_pairing_code(Role::Client);
    let client_token = c.pair(&code, "viewer").unwrap().token;
    assert_eq!(get("/api/stats", Some(&client_token)).await.unwrap().status(), 200);
    assert_eq!(get("/api/settings/alerts", Some(&client_token)).await.unwrap().status(), 403);
    let put = |token: &str, body: Value| http.put(format!("{url}/api/settings/alerts")).bearer_auth(token).json(&body).send();
    assert_eq!(put(&client_token, json!({})).await.unwrap().status(), 403);
    assert_eq!(put(TOKEN, json!({ "webhooks": [{ "url": "file:///etc/passwd" }] })).await.unwrap().status(), 400);

    // Configure a webhook.
    let (hook_url, received) = hook_server().await;
    let r = put(TOKEN, json!({ "webhooks": [{ "url": hook_url, "kind": "json" }] })).await.unwrap();
    assert_eq!(r.status(), 200);
    let saved: Value = get("/api/settings/alerts", Some(TOKEN)).await.unwrap().json().await.unwrap();
    assert_eq!(saved["webhooks"][0]["url"], hook_url.as_str());
    assert_eq!(saved["device_offline_after_secs"], 300);

    // A device.
    let dir = std::env::temp_dir().join(format!("mito-test-{}-mon", mito_proto::new_id()));
    let mut cfg = WorkerConfig::new(dir.clone());
    cfg.coordinator = Some(url.clone());
    cfg.token = Some(TOKEN.into());
    cfg.name = Some("laptop".into());
    cfg.device_id = Some("dev-laptop".into());
    cfg.reserve_mb = Some(0);
    cfg.docker = false;
    cfg.sim = Simulation { mem_mb: Some(4000), cpus: Some(4), ..Default::default() };
    cfg.policy = Policy { min_battery: 20.0, only_when_charging: false };
    let _worker = mito_worker::spawn(cfg);
    let c2 = c.clone();
    wait("device online", 10, || c2.device("dev-laptop").is_some_and(|d| d.online)).await;

    // One job that works, one that fails with some output.
    let ok = c.submit(JobSpec::new(JobKind::Shell { script: "echo fine".into() })).unwrap();
    let script = if cfg!(windows) { "echo boom& exit /b 3" } else { "echo boom; exit 3" };
    let bad = c.submit(JobSpec::new(JobKind::Shell { script: script.into() })).unwrap();
    for id in [&ok.id, &bad.id] {
        let c3 = c.clone();
        let id = id.clone();
        wait("job to finish", 20, || c3.job(&id).is_some_and(|j| j.state.is_terminal())).await;
    }
    assert_eq!(c.job(&ok.id).unwrap().state, JobState::Succeeded);
    assert_eq!(c.job(&bad.id).unwrap().state, JobState::Failed);

    // The failure reaches the webhook with its output tail.
    let r2 = received.clone();
    wait("webhook", 15, || !r2.lock().unwrap().is_empty()).await;
    let body: Value = serde_json::from_str(&received.lock().unwrap()[0]).unwrap();
    assert_eq!(body["event"], "job_failed");
    assert_eq!(body["job_id"], bad.id.as_str());
    assert_eq!(body["exit_code"], 3);
    assert_eq!(body["device"], "laptop");
    assert!(body["output_tail"].as_str().unwrap().contains("boom"), "{body}");
    assert!(!body.to_string().contains(TOKEN));

    // History fills in (the monitor samples every 10 s; sample twice now).
    let m = mito_coordinator::monitor::for_coordinator(&c);
    let now = chrono_ms();
    m.sample_now(&c, now);
    m.sample_now(&c, now + 10_000);
    let h: Value = get("/api/devices/laptop/history?window=1h", Some(TOKEN)).await.unwrap().json().await.unwrap();
    assert_eq!(h["name"], "laptop");
    assert_eq!(h["resolution_secs"], 10);
    let samples = h["samples"].as_array().unwrap();
    assert!(!samples.is_empty(), "{h}");
    assert_eq!(samples.last().unwrap()["online"], true);
    assert_eq!(samples.last().unwrap()["mem_total_mb"], 4000);
    let h24: Value = get("/api/devices/dev-laptop/history?window=24h", Some(TOKEN)).await.unwrap().json().await.unwrap();
    assert_eq!(h24["resolution_secs"], 60);
    assert!(!h24["samples"].as_array().unwrap().is_empty());
    assert_eq!(get("/api/devices/nope/history", Some(TOKEN)).await.unwrap().status(), 404);
    assert_eq!(get("/api/devices/laptop/history?window=banana", Some(TOKEN)).await.unwrap().status(), 400);

    // Stats.
    let s: Value = get("/api/stats?window=24h", Some(TOKEN)).await.unwrap().json().await.unwrap();
    assert_eq!(s["total"], 2, "{s}");
    assert_eq!(s["by_state"]["succeeded"], 1);
    assert_eq!(s["by_state"]["failed"], 1);
    assert_eq!(s["success_rate"], 0.5);
    assert_eq!(s["by_device"][0]["name"], "laptop");
    assert_eq!(s["top_failures"][0]["count"], 1);
    assert!(s["duration"]["p50_ms"].is_number());

    // Prometheus.
    let r = get("/api/metrics", Some(TOKEN)).await.unwrap();
    assert_eq!(r.status(), 200);
    assert!(r.headers()["content-type"].to_str().unwrap().starts_with("text/plain"));
    let text = r.text().await.unwrap();
    assert!(text.contains("mito_device_online{device=\"laptop\",platform="), "{text}");
    assert!(text.contains("mito_jobs_finished_total{state=\"failed\"} 1"), "{text}");
    assert!(text.contains("mito_workers_connected 1"), "{text}");
    assert!(text.contains("mito_build_info{version="));
    assert_eq!(get("/api/metrics", None).await.unwrap().status(), 401);

    let _ = std::fs::remove_dir_all(dir);
}

fn chrono_ms() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_millis() as i64
}
