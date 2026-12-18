//! Alert webhooks: configuration, debouncing and payload building (all pure),
//! plus the HTTP delivery.

use std::collections::{HashMap, HashSet, VecDeque};
use std::time::Duration;

use anyhow::{Result, bail};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use mito_proto::{Job, JobState};

pub const MAX_WEBHOOKS: usize = 20;
pub const MAX_ALERTS_PER_HOUR: usize = 30;
pub const OUTPUT_TAIL_BYTES: usize = 1024;
const HOUR_MS: i64 = 3_600_000;
const SEEN_CAP: usize = 2048;

// ----- configuration -------------------------------------------------------------

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum WebhookKind {
    #[default]
    Json,
    Ntfy,
    Discord,
    Slack,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Webhook {
    pub url: String,
    #[serde(default)]
    pub kind: WebhookKind,
}

/// Alerts are held back between `start_hour` and `end_hour` (0-23, local time
/// at `utc_offset_minutes`). The window may wrap midnight.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct QuietHours {
    pub start_hour: u8,
    pub end_hour: u8,
    #[serde(default)]
    pub utc_offset_minutes: i32,
}

fn yes() -> bool {
    true
}
fn default_offline() -> u64 {
    300
}
fn default_requeues() -> u32 {
    3
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct AlertConfig {
    #[serde(default)]
    pub webhooks: Vec<Webhook>,
    #[serde(default = "default_offline")]
    pub device_offline_after_secs: u64,
    #[serde(default = "yes")]
    pub on_job_failed: bool,
    #[serde(default = "yes")]
    pub on_job_timeout: bool,
    #[serde(default = "yes")]
    pub on_memory_exceeded: bool,
    /// Alert when a job has been re-queued after lost devices this many times
    /// (its `attempt` reaches this). 0 turns it off.
    #[serde(default = "default_requeues")]
    pub requeue_alert_attempts: u32,
    #[serde(default)]
    pub quiet_hours: Option<QuietHours>,
}

impl Default for AlertConfig {
    fn default() -> Self {
        AlertConfig {
            webhooks: vec![],
            device_offline_after_secs: default_offline(),
            on_job_failed: true,
            on_job_timeout: true,
            on_memory_exceeded: true,
            requeue_alert_attempts: default_requeues(),
            quiet_hours: None,
        }
    }
}

/// Webhook URLs must be plain http(s) with a host.
pub fn check_url(url: &str) -> Result<()> {
    let u = reqwest::Url::parse(url).map_err(|e| anyhow::anyhow!("bad webhook url: {e}"))?;
    if !matches!(u.scheme(), "http" | "https") {
        bail!("webhook url must be http or https");
    }
    if u.host_str().is_none() {
        bail!("webhook url needs a host");
    }
    Ok(())
}

impl AlertConfig {
    pub fn validate(&self) -> Result<()> {
        if self.webhooks.len() > MAX_WEBHOOKS {
            bail!("at most {MAX_WEBHOOKS} webhooks");
        }
        for w in &self.webhooks {
            check_url(&w.url)?;
        }
        if self.device_offline_after_secs == 0 {
            bail!("device_offline_after_secs must be at least 1");
        }
        if let Some(q) = &self.quiet_hours {
            if q.start_hour > 23 || q.end_hour > 23 {
                bail!("quiet hours are 0-23");
            }
            if !(-14 * 60..=14 * 60).contains(&q.utc_offset_minutes) {
                bail!("utc_offset_minutes out of range");
            }
        }
        Ok(())
    }
}

pub fn in_quiet_hours(q: &QuietHours, now_ms: i64) -> bool {
    let local_min = now_ms.div_euclid(60_000) + q.utc_offset_minutes as i64;
    let hour = local_min.div_euclid(60).rem_euclid(24) as u8;
    match q.start_hour.cmp(&q.end_hour) {
        std::cmp::Ordering::Less => hour >= q.start_hour && hour < q.end_hour,
        std::cmp::Ordering::Greater => hour >= q.start_hour || hour < q.end_hour,
        std::cmp::Ordering::Equal => false,
    }
}

// ----- alerts and the debounce engine ------------------------------------------

#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AlertKind {
    DeviceOffline,
    DeviceRecovered,
    JobFailed,
    JobTimedOut,
    JobMemoryExceeded,
    JobRequeued,
    Summary,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Alert {
    pub kind: AlertKind,
    pub title: String,
    pub message: String,
    pub device: Option<String>,
    pub job_id: Option<String>,
    pub state: Option<String>,
    pub exit_code: Option<i32>,
    pub output_tail: Option<String>,
    pub ts_ms: i64,
}

impl Alert {
    fn new(kind: AlertKind, title: String, message: String, ts_ms: i64) -> Alert {
        Alert { kind, title, message, device: None, job_id: None, state: None, exit_code: None, output_tail: None, ts_ms }
    }
}

/// What the engine needs to know about a device.
pub struct DeviceObs {
    pub id: String,
    pub name: String,
    pub online: bool,
    pub last_seen_ms: i64,
}

struct Outage {
    since_ms: i64,
    alerted: bool,
}

#[derive(Default)]
pub struct Engine {
    outages: HashMap<String, Outage>,
    seen: HashSet<(String, &'static str, u32)>,
    seen_order: VecDeque<(String, &'static str, u32)>,
    sent: VecDeque<i64>,
    suppressed: usize,
}

impl Engine {
    /// One alert per device per outage, once it has been offline for the
    /// threshold; and one when it comes back (only if we alerted).
    pub fn check_devices(&mut self, cfg: &AlertConfig, now_ms: i64, devices: &[DeviceObs]) -> Vec<Alert> {
        let mut out = vec![];
        let live: HashSet<&str> = devices.iter().map(|d| d.id.as_str()).collect();
        self.outages.retain(|k, _| live.contains(k.as_str()));
        for d in devices {
            if d.online {
                if let Some(o) = self.outages.remove(&d.id)
                    && o.alerted
                {
                    let mut a = Alert::new(
                        AlertKind::DeviceRecovered,
                        format!("Device back online: {}", d.name),
                        format!("{} is online again after {}.", d.name, human_secs((now_ms - o.since_ms) / 1000)),
                        now_ms,
                    );
                    a.device = Some(d.name.clone());
                    out.push(a);
                }
                continue;
            }
            let o = self.outages.entry(d.id.clone()).or_insert(Outage {
                since_ms: if d.last_seen_ms > 0 { d.last_seen_ms.min(now_ms) } else { now_ms },
                alerted: false,
            });
            if !o.alerted && now_ms - o.since_ms >= cfg.device_offline_after_secs as i64 * 1000 {
                o.alerted = true;
                let mut a = Alert::new(
                    AlertKind::DeviceOffline,
                    format!("Device offline: {}", d.name),
                    format!("{} has been offline for {}.", d.name, human_secs((now_ms - o.since_ms) / 1000)),
                    now_ms,
                );
                a.device = Some(d.name.clone());
                out.push(a);
            }
        }
        out
    }

    /// An alert for a job event, if the config wants one and we have not
    /// already raised it for this job, state and attempt.
    pub fn on_job(&mut self, cfg: &AlertConfig, job: &Job, device_name: Option<&str>, now_ms: i64) -> Option<Alert> {
        let (kind, verb) = match job.state {
            JobState::Failed if cfg.on_job_failed => (AlertKind::JobFailed, "failed"),
            JobState::TimedOut if cfg.on_job_timeout => (AlertKind::JobTimedOut, "timed out"),
            JobState::MemoryExceeded if cfg.on_memory_exceeded => (AlertKind::JobMemoryExceeded, "exceeded its memory limit"),
            JobState::Queued if cfg.requeue_alert_attempts > 0 && job.attempt >= cfg.requeue_alert_attempts => {
                (AlertKind::JobRequeued, "was re-queued again after losing its device")
            }
            _ => return None,
        };
        let key = (job.id.clone(), job.state.as_str(), job.attempt);
        if !self.seen.insert(key.clone()) {
            return None;
        }
        self.seen_order.push_back(key);
        while self.seen_order.len() > SEEN_CAP {
            if let Some(k) = self.seen_order.pop_front() {
                self.seen.remove(&k);
            }
        }
        let label = job.spec.name.clone().unwrap_or_else(|| crate::monitor::stats::kind_label(&job.spec.kind));
        let mut msg = format!("Job {} ({label}) {verb}", short_id(&job.id));
        if let Some(d) = device_name {
            msg.push_str(&format!(" on {d}"));
        }
        msg.push_str(&format!(" (attempt {})", job.attempt));
        if let Some(c) = job.exit_code {
            msg.push_str(&format!(", exit code {c}"));
        }
        msg.push('.');
        if let Some(e) = job.error.as_deref().filter(|e| !e.trim().is_empty()) {
            msg.push_str(&format!(" {}", e.lines().next().unwrap_or("")));
        }
        let mut a = Alert::new(kind, format!("Job {verb}: {label}"), msg, now_ms);
        a.device = device_name.map(str::to_string);
        a.job_id = Some(job.id.clone());
        a.state = Some(job.state.as_str().to_string());
        a.exit_code = job.exit_code;
        Some(a)
    }

    /// Apply quiet hours and the hourly rate limit. Alerts over the limit are
    /// counted and summarised in one message once there is room again.
    pub fn throttle(&mut self, cfg: &AlertConfig, now_ms: i64, alerts: Vec<Alert>) -> Vec<Alert> {
        if cfg.quiet_hours.as_ref().is_some_and(|q| in_quiet_hours(q, now_ms)) {
            return vec![];
        }
        while self.sent.front().is_some_and(|t| now_ms - t >= HOUR_MS) {
            self.sent.pop_front();
        }
        let mut out = vec![];
        if self.suppressed > 0 && self.sent.len() < MAX_ALERTS_PER_HOUR {
            let n = self.suppressed;
            self.suppressed = 0;
            self.sent.push_back(now_ms);
            out.push(Alert::new(
                AlertKind::Summary,
                format!("{n} more alerts were held back"),
                format!("{n} alerts were not sent because of the limit of {MAX_ALERTS_PER_HOUR} per hour. Check `mito stats`."),
                now_ms,
            ));
        }
        for a in alerts {
            // Keep one slot free for the summary.
            if self.sent.len() < MAX_ALERTS_PER_HOUR - 1 {
                self.sent.push_back(now_ms);
                out.push(a);
            } else {
                self.suppressed += 1;
            }
        }
        out
    }
}

fn short_id(id: &str) -> &str {
    &id[..id.len().min(8)]
}

fn human_secs(s: i64) -> String {
    let s = s.max(0);
    match s {
        0..=119 => format!("{s}s"),
        120..=7199 => format!("{}m", s / 60),
        _ => format!("{}h {}m", s / 3600, (s % 3600) / 60),
    }
}

// ----- payloads --------------------------------------------------------------------

/// The last `max` bytes of `s`, on a character boundary.
pub fn tail(s: &str, max: usize) -> &str {
    if s.len() <= max {
        return s;
    }
    let mut i = s.len() - max;
    while !s.is_char_boundary(i) {
        i += 1;
    }
    &s[i..]
}

#[derive(Debug, PartialEq)]
pub struct Outgoing {
    pub content_type: &'static str,
    pub headers: Vec<(&'static str, String)>,
    pub body: String,
}

fn plain_text(a: &Alert) -> String {
    let mut t = format!("{}\n{}", a.title, a.message);
    if let Some(o) = a.output_tail.as_deref().filter(|o| !o.is_empty()) {
        t.push_str("\n\n");
        t.push_str(tail(o, OUTPUT_TAIL_BYTES));
    }
    t
}

/// Header values must be visible ASCII.
fn header_safe(s: &str) -> String {
    s.chars().map(|c| if c.is_ascii() && !c.is_ascii_control() { c } else { '?' }).collect()
}

pub fn build_payload(kind: WebhookKind, a: &Alert) -> Outgoing {
    match kind {
        WebhookKind::Json => {
            let mut v = json!({
                "source": "mito",
                "event": a.kind,
                "title": a.title,
                "message": a.message,
                "ts_ms": a.ts_ms,
            });
            let m = v.as_object_mut().unwrap();
            if let Some(d) = &a.device {
                m.insert("device".into(), json!(d));
            }
            if let Some(j) = &a.job_id {
                m.insert("job_id".into(), json!(j));
            }
            if let Some(s) = &a.state {
                m.insert("state".into(), json!(s));
            }
            if let Some(c) = a.exit_code {
                m.insert("exit_code".into(), json!(c));
            }
            if let Some(o) = &a.output_tail {
                m.insert("output_tail".into(), Value::String(tail(o, OUTPUT_TAIL_BYTES).to_string()));
            }
            Outgoing { content_type: "application/json", headers: vec![], body: v.to_string() }
        }
        WebhookKind::Ntfy => {
            let (priority, tags) = match a.kind {
                AlertKind::DeviceRecovered => ("default", "white_check_mark"),
                AlertKind::Summary => ("default", "speech_balloon"),
                AlertKind::DeviceOffline => ("high", "warning,electric_plug"),
                _ => ("high", "warning"),
            };
            let mut body = a.message.clone();
            if let Some(o) = a.output_tail.as_deref().filter(|o| !o.is_empty()) {
                body.push_str("\n\n");
                body.push_str(tail(o, OUTPUT_TAIL_BYTES));
            }
            Outgoing {
                content_type: "text/plain; charset=utf-8",
                headers: vec![("Title", header_safe(&a.title)), ("Priority", priority.into()), ("Tags", tags.into())],
                body,
            }
        }
        WebhookKind::Discord => {
            let mut text = format!("**{}**\n{}", a.title, a.message);
            if let Some(o) = a.output_tail.as_deref().filter(|o| !o.is_empty()) {
                text.push_str(&format!("\n```\n{}\n```", tail(&o.replace("```", "'''"), OUTPUT_TAIL_BYTES)));
            }
            // Discord rejects messages over 2000 characters.
            let content: String = text.chars().take(2000).collect();
            Outgoing { content_type: "application/json", headers: vec![], body: json!({ "content": content }).to_string() }
        }
        WebhookKind::Slack => Outgoing {
            content_type: "application/json",
            headers: vec![],
            body: json!({ "text": plain_text(a) }).to_string(),
        },
    }
}

pub fn client() -> reqwest::Client {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        // Only follow a few redirects, and only to http(s) targets.
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            if attempt.previous().len() >= 3 {
                attempt.error("too many redirects")
            } else if matches!(attempt.url().scheme(), "http" | "https") {
                attempt.follow()
            } else {
                attempt.stop()
            }
        }))
        .user_agent(concat!("mito-coordinator/", env!("CARGO_PKG_VERSION")))
        .build()
        .expect("http client")
}

/// Send one alert to one webhook, retrying once. Returns whether it got through.
pub async fn deliver(client: &reqwest::Client, hook: &Webhook, a: &Alert) -> bool {
    let out = build_payload(hook.kind, a);
    for attempt in 0..2 {
        let mut req = client.post(&hook.url).header("Content-Type", out.content_type).body(out.body.clone());
        for (k, v) in &out.headers {
            req = req.header(*k, v);
        }
        match req.send().await {
            Ok(r) if r.status().is_success() => return true,
            Ok(r) => tracing::warn!(status = %r.status(), host = %host_of(&hook.url), "alert webhook refused"),
            Err(e) => tracing::warn!(error = %e.without_url(), host = %host_of(&hook.url), "alert webhook failed"),
        }
        if attempt == 0 {
            tokio::time::sleep(Duration::from_secs(2)).await;
        }
    }
    false
}

/// For logs: the URL path may hold a secret (Discord, Slack), the host does not.
fn host_of(url: &str) -> String {
    reqwest::Url::parse(url).ok().and_then(|u| u.host_str().map(str::to_string)).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cfg() -> AlertConfig {
        AlertConfig { device_offline_after_secs: 60, ..Default::default() }
    }

    fn dev(online: bool, last_seen_ms: i64) -> DeviceObs {
        DeviceObs { id: "d1".into(), name: "alpha".into(), online, last_seen_ms }
    }

    fn alert(kind: AlertKind) -> Alert {
        Alert::new(kind, "t".into(), "m".into(), 0)
    }

    #[test]
    fn urls_must_be_http() {
        assert!(check_url("https://ntfy.sh/topic").is_ok());
        assert!(check_url("http://127.0.0.1:9/x").is_ok());
        assert!(check_url("file:///etc/passwd").is_err());
        assert!(check_url("ftp://x/y").is_err());
        assert!(check_url("javascript:alert(1)").is_err());
        assert!(check_url("not a url").is_err());
    }

    #[test]
    fn config_defaults_and_validation() {
        let c: AlertConfig = serde_json::from_str("{}").unwrap();
        assert_eq!(c, AlertConfig::default());
        assert_eq!(c.device_offline_after_secs, 300);
        let c: AlertConfig = serde_json::from_str(r#"{"webhooks":[{"url":"https://x.test/h","kind":"ntfy"}]}"#).unwrap();
        assert_eq!(c.webhooks[0].kind, WebhookKind::Ntfy);
        assert!(c.validate().is_ok());
        let bad = AlertConfig { webhooks: vec![Webhook { url: "gopher://x".into(), kind: WebhookKind::Json }], ..Default::default() };
        assert!(bad.validate().is_err());
        let bad = AlertConfig { quiet_hours: Some(QuietHours { start_hour: 24, end_hour: 1, utc_offset_minutes: 0 }), ..Default::default() };
        assert!(bad.validate().is_err());
    }

    #[test]
    fn offline_alert_once_per_outage_then_recovery() {
        let mut e = Engine::default();
        let c = cfg();
        // Offline 30 s: below the threshold.
        assert!(e.check_devices(&c, 130_000, &[dev(false, 100_000)]).is_empty());
        // Offline 70 s: alert.
        let a = e.check_devices(&c, 170_000, &[dev(false, 100_000)]);
        assert_eq!(a.len(), 1);
        assert_eq!(a[0].kind, AlertKind::DeviceOffline);
        // Still offline: no repeat.
        assert!(e.check_devices(&c, 500_000, &[dev(false, 100_000)]).is_empty());
        // Back: one recovery.
        let a = e.check_devices(&c, 600_000, &[dev(true, 600_000)]);
        assert_eq!(a.len(), 1);
        assert_eq!(a[0].kind, AlertKind::DeviceRecovered);
        assert!(e.check_devices(&c, 610_000, &[dev(true, 610_000)]).is_empty());
        // A second outage alerts again.
        assert_eq!(e.check_devices(&c, 700_000, &[dev(false, 620_000)]).len(), 1);
    }

    #[test]
    fn brief_blip_is_silent() {
        let mut e = Engine::default();
        let c = cfg();
        assert!(e.check_devices(&c, 110_000, &[dev(false, 100_000)]).is_empty());
        assert!(e.check_devices(&c, 120_000, &[dev(true, 120_000)]).is_empty());
    }

    fn job(state: JobState, attempt: u32) -> Job {
        let spec: mito_proto::JobSpec = serde_json::from_value(json!({"kind": {"type": "shell", "script": "exit 3"}})).unwrap();
        Job {
            id: "abcdef1234567890".into(),
            spec,
            state,
            device_id: None,
            attempt,
            created_ms: 0,
            started_ms: None,
            finished_ms: None,
            exit_code: Some(3),
            error: Some("exited with 3".into()),
            peak_mem_mb: None,
            pending_reason: None,
            mem_now_mb: None,
            changes: None,
            activity: None,
            agent_session: None,
            summary: None,
            restarts: 0,
        }
    }

    #[test]
    fn job_alerts_follow_config_and_dedupe() {
        let mut e = Engine::default();
        let mut c = cfg();
        let a = e.on_job(&c, &job(JobState::Failed, 1), Some("alpha"), 1).unwrap();
        assert_eq!(a.kind, AlertKind::JobFailed);
        assert!(a.message.contains("alpha") && a.message.contains("exit code 3"));
        // The same event again is ignored.
        assert!(e.on_job(&c, &job(JobState::Failed, 1), Some("alpha"), 2).is_none());
        // Succeeded and cancelled never alert.
        assert!(e.on_job(&c, &job(JobState::Succeeded, 1), None, 3).is_none());
        assert!(e.on_job(&c, &job(JobState::Cancelled, 1), None, 3).is_none());
        c.on_job_timeout = false;
        assert!(e.on_job(&c, &job(JobState::TimedOut, 1), None, 4).is_none());
        assert_eq!(e.on_job(&c, &job(JobState::MemoryExceeded, 1), None, 5).unwrap().kind, AlertKind::JobMemoryExceeded);
        // Re-queued: only from the configured attempt.
        assert!(e.on_job(&c, &job(JobState::Queued, 2), None, 6).is_none());
        assert_eq!(e.on_job(&c, &job(JobState::Queued, 3), None, 7).unwrap().kind, AlertKind::JobRequeued);
        c.on_job_failed = false;
        assert!(e.on_job(&c, &job(JobState::Failed, 9), None, 8).is_none());
    }

    #[test]
    fn rate_limit_summarises_the_rest() {
        let mut e = Engine::default();
        let c = cfg();
        let batch: Vec<Alert> = (0..40).map(|_| alert(AlertKind::JobFailed)).collect();
        let sent = e.throttle(&c, 1_000, batch);
        assert_eq!(sent.len(), MAX_ALERTS_PER_HOUR - 1);
        assert_eq!(e.suppressed, 11);
        // Still inside the hour: only one slot, taken by the summary.
        let sent = e.throttle(&c, 2_000, vec![alert(AlertKind::JobFailed)]);
        assert_eq!(sent.len(), 1);
        assert_eq!(sent[0].kind, AlertKind::Summary);
        assert!(sent[0].title.contains("11"));
        // An hour later there is room again.
        let sent = e.throttle(&c, 2 * HOUR_MS, vec![alert(AlertKind::JobFailed)]);
        assert_eq!(sent.len(), 2);
        assert_eq!(sent[0].kind, AlertKind::Summary);
    }

    #[test]
    fn quiet_hours_wrap_midnight() {
        let q = QuietHours { start_hour: 22, end_hour: 7, utc_offset_minutes: 0 };
        let at = |h: i64| h * HOUR_MS + 5 * 60_000;
        assert!(in_quiet_hours(&q, at(23)));
        assert!(in_quiet_hours(&q, at(3)));
        assert!(!in_quiet_hours(&q, at(7)));
        assert!(!in_quiet_hours(&q, at(12)));
        let q = QuietHours { start_hour: 22, end_hour: 7, utc_offset_minutes: 120 };
        assert!(in_quiet_hours(&q, at(20))); // 22:05 local
        let mut e = Engine::default();
        let c = AlertConfig { quiet_hours: Some(QuietHours { start_hour: 0, end_hour: 23, utc_offset_minutes: 0 }), ..Default::default() };
        assert!(e.throttle(&c, at(3), vec![alert(AlertKind::JobFailed)]).is_empty());
        assert_eq!(e.suppressed, 0);
    }

    #[test]
    fn tail_respects_chars_and_size() {
        assert_eq!(tail("hello", 10), "hello");
        assert_eq!(tail("hello", 3), "llo");
        let s = "aé".repeat(1000);
        let t = tail(&s, 1024);
        assert!(t.len() <= 1024);
        assert!(s.ends_with(t));
    }

    fn failed_alert() -> Alert {
        let mut a = alert(AlertKind::JobFailed);
        a.title = "Job failed: ünï".into();
        a.message = "Job abc failed".into();
        a.job_id = Some("abc".into());
        a.output_tail = Some("x".repeat(5000) + "END");
        a
    }

    #[test]
    fn payloads_for_each_kind() {
        let a = failed_alert();
        let j = build_payload(WebhookKind::Json, &a);
        let v: Value = serde_json::from_str(&j.body).unwrap();
        assert_eq!(v["event"], "job_failed");
        assert_eq!(v["job_id"], "abc");
        let tailed = v["output_tail"].as_str().unwrap();
        assert!(tailed.len() <= OUTPUT_TAIL_BYTES && tailed.ends_with("END"));

        let n = build_payload(WebhookKind::Ntfy, &a);
        assert_eq!(n.headers[0], ("Title", "Job failed: ?n?".to_string()));
        assert!(n.body.ends_with("END") && n.body.len() < 1200);

        let d = build_payload(WebhookKind::Discord, &a);
        let v: Value = serde_json::from_str(&d.body).unwrap();
        assert!(v["content"].as_str().unwrap().chars().count() <= 2000);

        let s = build_payload(WebhookKind::Slack, &a);
        let v: Value = serde_json::from_str(&s.body).unwrap();
        assert!(v["text"].as_str().unwrap().contains("Job abc failed"));
    }

    #[test]
    fn discord_truncates_to_2000_chars() {
        let mut a = alert(AlertKind::JobFailed);
        a.message = "é".repeat(5000);
        let d = build_payload(WebhookKind::Discord, &a);
        let v: Value = serde_json::from_str(&d.body).unwrap();
        assert_eq!(v["content"].as_str().unwrap().chars().count(), 2000);
    }
}
