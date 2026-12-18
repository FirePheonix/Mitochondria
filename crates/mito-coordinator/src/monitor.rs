//! Monitoring: device history, job statistics, Prometheus metrics and alert
//! webhooks. A pure consumer of the coordinator's event stream and its
//! read-only views; it never changes scheduling state.

pub mod alerts;
pub mod history;
pub mod metrics;
pub mod stats;

use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};
use std::sync::{Arc, Mutex, MutexGuard, Weak};
use std::time::{Duration, Instant};

use axum::extract::{Path, Query, State};
use axum::http::{StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::json;
use tokio::sync::broadcast::error::RecvError;
use tracing::warn;
use mito_proto::{DeviceView, Event, Job};

use crate::state::Coordinator;
use alerts::{Alert, AlertConfig, AlertKind, DeviceObs, Engine};
use history::{History, Sample};

type Shared = Arc<Coordinator>;

const SAMPLE_EVERY: Duration = Duration::from_secs(10);
const KV_KEY: &str = "monitor.alerts";
const COUNTED_CAP: usize = 4096;

#[derive(Default)]
struct Inner {
    history: History,
    engine: Engine,
    config: AlertConfig,
    finished: BTreeMap<String, u64>,
    counted: HashSet<String>,
    counted_order: VecDeque<String>,
}

pub struct Monitor {
    started: Instant,
    inner: Mutex<Inner>,
    http: reqwest::Client,
}

type Registry = Mutex<Vec<(Weak<Coordinator>, Arc<Monitor>)>>;
static REGISTRY: Registry = Mutex::new(Vec::new());

/// The monitor belonging to this coordinator, created on first use.
pub fn for_coordinator(c: &Shared) -> Arc<Monitor> {
    let mut reg = REGISTRY.lock().unwrap_or_else(|e| e.into_inner());
    reg.retain(|(w, _)| w.strong_count() > 0);
    if let Some((_, m)) = reg.iter().find(|(w, _)| std::ptr::eq(w.as_ptr(), Arc::as_ptr(c))) {
        return m.clone();
    }
    let mut inner = Inner::default();
    match c.db().kv_get(KV_KEY) {
        Ok(Some(s)) => match serde_json::from_str::<AlertConfig>(&s) {
            Ok(cfg) if cfg.validate().is_ok() => inner.config = cfg,
            _ => warn!("ignoring unreadable stored alert settings"),
        },
        Ok(None) => {}
        Err(e) => warn!(error = %e, "could not read alert settings"),
    }
    let m = Arc::new(Monitor { started: Instant::now(), inner: Mutex::new(inner), http: alerts::client() });
    reg.push((Arc::downgrade(c), m.clone()));
    m
}

/// Start the monitor for this coordinator (called from `serve`).
pub fn spawn(c: Shared) {
    let m = for_coordinator(&c);
    tokio::spawn(m.run(c));
}

fn now_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

fn sample_of(d: &DeviceView, ts_ms: i64) -> Sample {
    Sample {
        ts_ms,
        cpu_usage: d.resources.cpu_usage,
        mem_available_mb: d.resources.mem_available_mb,
        mem_total_mb: d.resources.mem_total_mb,
        schedulable_mb: d.schedulable_mb,
        battery_percent: d.resources.battery.as_ref().map(|b| b.percent),
        charging: d.resources.battery.as_ref().map(|b| b.charging),
        running_jobs: d.running_jobs.len() as u32,
        online: d.online,
    }
}

impl Monitor {
    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn alert_config(&self) -> AlertConfig {
        self.lock().config.clone()
    }

    async fn run(self: Arc<Self>, c: Shared) {
        let mut rx = c.subscribe();
        let mut tick = tokio::time::interval(SAMPLE_EVERY);
        tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        loop {
            tokio::select! {
                _ = tick.tick() => {
                    self.sample_now(&c, now_ms());
                    self.check_devices(&c, now_ms());
                }
                ev = rx.recv() => match ev {
                    Ok(Event::Job { job }) => self.on_job(&c, &job, now_ms()),
                    Ok(_) => {}
                    Err(RecvError::Lagged(n)) => warn!(missed = n, "monitor fell behind the event stream"),
                    Err(RecvError::Closed) => return,
                },
            }
        }
    }

    /// Record one sample for every known device.
    pub fn sample_now(&self, c: &Coordinator, ts_ms: i64) {
        let devices = c.devices();
        let mut g = self.lock();
        for d in &devices {
            g.history.record(&d.info.device_id, &d.info.name, sample_of(d, ts_ms));
        }
    }

    /// Look for devices that went offline or came back, and send alerts.
    pub fn check_devices(&self, c: &Coordinator, now: i64) {
        let obs: Vec<DeviceObs> = c
            .devices()
            .into_iter()
            .map(|d| DeviceObs { id: d.info.device_id, name: d.info.name, online: d.online, last_seen_ms: d.last_seen_ms })
            .collect();
        let (cfg, alerts) = {
            let mut g = self.lock();
            let cfg = g.config.clone();
            let found = g.engine.check_devices(&cfg, now, &obs);
            let sent = if cfg.webhooks.is_empty() { vec![] } else { g.engine.throttle(&cfg, now, found) };
            (cfg, sent)
        };
        self.send(cfg, alerts);
    }

    fn on_job(&self, c: &Coordinator, job: &Job, now: i64) {
        let mut g = self.lock();
        if job.state.is_terminal() && g.counted.insert(job.id.clone()) {
            g.counted_order.push_back(job.id.clone());
            while g.counted_order.len() > COUNTED_CAP {
                if let Some(old) = g.counted_order.pop_front() {
                    g.counted.remove(&old);
                }
            }
            *g.finished.entry(job.state.as_str().to_string()).or_default() += 1;
        }
        let cfg = g.config.clone();
        if cfg.webhooks.is_empty() {
            return;
        }
        let device_name = job.device_id.as_deref().and_then(|d| c.device(d)).map(|d| d.info.name);
        let Some(mut alert) = g.engine.on_job(&cfg, job, device_name.as_deref(), now) else { return };
        let sent = g.engine.throttle(&cfg, now, vec![alert.clone()]);
        drop(g);
        if sent.is_empty() {
            return;
        }
        if job.state.is_terminal() {
            alert.output_tail = Some(output_tail(c, &job.id));
        }
        let sent = sent.into_iter().map(|a| if a.kind == alert.kind { alert.clone() } else { a }).collect();
        self.send(cfg, sent);
    }

    /// Deliver in the background so a slow webhook never stalls the monitor.
    fn send(&self, cfg: AlertConfig, alerts: Vec<Alert>) {
        if alerts.is_empty() || cfg.webhooks.is_empty() {
            return;
        }
        let http = self.http.clone();
        tokio::spawn(async move {
            for a in &alerts {
                for hook in &cfg.webhooks {
                    alerts::deliver(&http, hook, a).await;
                }
            }
        });
    }
}

/// The last 1 KB of a job's own output (not the worker's system notes).
fn output_tail(c: &Coordinator, job_id: &str) -> String {
    let chunks = c.logs(job_id, None, 5_000).unwrap_or_default();
    let mut text = String::new();
    for ch in chunks.iter().filter(|ch| ch.stream != mito_proto::Stream::System) {
        text.push_str(&ch.data);
        // Keep memory bounded while scanning.
        if text.len() > 8 * alerts::OUTPUT_TAIL_BYTES {
            text = alerts::tail(&text, 2 * alerts::OUTPUT_TAIL_BYTES).to_string();
        }
    }
    alerts::tail(&text, alerts::OUTPUT_TAIL_BYTES).to_string()
}

// ----- HTTP ------------------------------------------------------------------------

/// Read-only monitoring routes (any API token).
pub fn router() -> Router<Shared> {
    Router::new()
        .route("/api/devices/{id}/history", get(device_history))
        .route("/api/stats", get(job_stats))
        .route("/api/metrics", get(prometheus))
}

/// Alert settings (admin only: webhook URLs can carry secrets).
pub fn admin_router() -> Router<Shared> {
    Router::new()
        .route("/api/settings/alerts", get(get_alerts).put(put_alerts))
        .route("/api/settings/alerts/test", axum::routing::post(test_alert))
}

struct Fail(StatusCode, String);

impl IntoResponse for Fail {
    fn into_response(self) -> Response {
        (self.0, Json(json!({ "error": self.1 }))).into_response()
    }
}

fn bad(m: impl std::fmt::Display) -> Fail {
    Fail(StatusCode::BAD_REQUEST, m.to_string())
}

#[derive(Deserialize)]
struct WindowQuery {
    window: Option<String>,
}

fn window_ms(q: &WindowQuery, default: &str, max_ms: i64) -> Result<(String, i64), Fail> {
    let w = q.window.clone().unwrap_or_else(|| default.to_string());
    match stats::parse_window(&w) {
        Some(ms) if ms <= max_ms => Ok((w, ms)),
        _ => Err(bad(format!("bad window '{w}' (try 1h or 24h)"))),
    }
}

async fn device_history(State(c): State<Shared>, Path(id): Path<String>, Query(q): Query<WindowQuery>) -> Result<Json<serde_json::Value>, Fail> {
    let (window, ms) = window_ms(&q, "1h", 24 * 3_600_000)?;
    let m = for_coordinator(&c);
    let known = c.device(&id);
    let key = known.as_ref().map(|d| d.info.device_id.clone()).unwrap_or_else(|| id.clone());
    let fine = ms <= 3_600_000;
    let found = {
        let g = m.lock();
        let key = g.history.find(&key).unwrap_or(key);
        g.history.samples(&key, fine).map(|(name, s)| (key, name, s))
    };
    let (device_id, name, mut samples) = match (found, known) {
        (Some(f), _) => f,
        (None, Some(d)) => (d.info.device_id, d.info.name, vec![]),
        (None, None) => return Err(Fail(StatusCode::NOT_FOUND, "no such device".into())),
    };
    let cutoff = now_ms() - ms;
    samples.retain(|s| s.ts_ms >= cutoff);
    Ok(Json(json!({
        "device_id": device_id,
        "name": name,
        "window": window,
        "resolution_secs": if fine { 10 } else { 60 },
        "samples": samples,
    })))
}

async fn job_stats(State(c): State<Shared>, Query(q): Query<WindowQuery>) -> Result<Json<stats::Stats>, Fail> {
    let (_, ms) = window_ms(&q, "24h", 30 * 86_400_000)?;
    let names: HashMap<String, String> = c.devices().into_iter().map(|d| (d.info.device_id, d.info.name)).collect();
    let jobs = c.jobs(None, stats::MAX_JOBS);
    Ok(Json(stats::compute(&jobs, now_ms(), ms, &names)))
}

async fn prometheus(State(c): State<Shared>) -> Response {
    let m = for_coordinator(&c);
    let devices = c.devices();
    let summary = c.summary();
    let mut by_state: BTreeMap<String, u64> = BTreeMap::new();
    for j in c.jobs(None, usize::MAX) {
        *by_state.entry(j.state.as_str().to_string()).or_default() += 1;
    }
    let finished = m.lock().finished.clone();
    let body = metrics::render(&metrics::Inputs {
        devices: &devices,
        summary: &summary,
        jobs_by_state: &by_state,
        finished_total: &finished,
        uptime_secs: m.started.elapsed().as_secs_f64(),
        version: env!("CARGO_PKG_VERSION"),
    });
    ([(header::CONTENT_TYPE, "text/plain; version=0.0.4; charset=utf-8")], body).into_response()
}

async fn get_alerts(State(c): State<Shared>) -> Json<AlertConfig> {
    Json(for_coordinator(&c).alert_config())
}

async fn put_alerts(State(c): State<Shared>, Json(cfg): Json<AlertConfig>) -> Result<Json<AlertConfig>, Fail> {
    cfg.validate().map_err(bad)?;
    let text = serde_json::to_string(&cfg).map_err(bad)?;
    c.db().kv_set(KV_KEY, &text).map_err(|e| Fail(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    for_coordinator(&c).lock().config = cfg.clone();
    Ok(Json(cfg))
}

async fn test_alert(State(c): State<Shared>) -> Result<Json<serde_json::Value>, Fail> {
    let m = for_coordinator(&c);
    let cfg = m.alert_config();
    if cfg.webhooks.is_empty() {
        return Err(bad("no webhooks configured"));
    }
    let a = Alert {
        kind: AlertKind::Summary,
        title: "Mitochondria test alert".into(),
        message: "If you can read this, Mitochondria alerts reach you.".into(),
        device: None,
        job_id: None,
        state: None,
        exit_code: None,
        output_tail: None,
        ts_ms: now_ms(),
    };
    let mut results = vec![];
    for hook in &cfg.webhooks {
        let ok = alerts::deliver(&m.http, hook, &a).await;
        results.push(json!({ "url": hook.url, "ok": ok }));
    }
    Ok(Json(json!({ "results": results })))
}
