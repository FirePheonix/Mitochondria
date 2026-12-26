//! `mito stats`, `mito history` and `mito alerts`.

use anyhow::{Result, bail};
use clap::Subcommand;
use serde_json::{Value, json};

use crate::client::Client;

#[derive(Subcommand)]
pub enum MonitorCmd {
    /// Job statistics: success rate, durations, queue wait, failures.
    Stats {
        /// Time window: 1h, 24h, 7d...
        #[arg(long, default_value = "24h")]
        window: String,
        #[arg(long)]
        json: bool,
    },
    /// A device's recent CPU, memory and job load as sparklines.
    History {
        /// Device name or id.
        device: String,
        /// 1h (10 s samples) or up to 24h (1 minute averages).
        #[arg(long, default_value = "1h")]
        window: String,
        #[arg(long)]
        json: bool,
    },
    /// Show or change the alert webhooks (admin).
    Alerts {
        #[command(subcommand)]
        cmd: AlertsCmd,
    },
}

#[derive(Subcommand)]
pub enum AlertsCmd {
    /// Show the current alert settings.
    Show,
    /// Send alerts to this URL.
    AddWebhook {
        url: String,
        /// json (default), ntfy, discord or slack.
        #[arg(long, default_value = "json")]
        kind: String,
    },
    /// Stop sending alerts to this URL.
    RemoveWebhook { url: String },
    /// Change what raises an alert.
    Set {
        /// Alert when a device has been offline this long.
        #[arg(long)]
        offline_after_secs: Option<u64>,
        #[arg(long)]
        on_job_failed: Option<bool>,
        #[arg(long)]
        on_job_timeout: Option<bool>,
        #[arg(long)]
        on_memory_exceeded: Option<bool>,
        /// Alert when a job has been re-queued this many times (0 = never).
        #[arg(long)]
        requeue_alert_attempts: Option<u32>,
        /// Hold alerts between these hours, e.g. 22-7 (UTC unless --utc-offset-minutes).
        #[arg(long, conflicts_with = "no_quiet_hours")]
        quiet_hours: Option<String>,
        #[arg(long, default_value_t = 0)]
        utc_offset_minutes: i32,
        #[arg(long)]
        no_quiet_hours: bool,
    },
    /// Send a test alert to every webhook.
    Test,
}

pub async fn run(c: &Client, cmd: MonitorCmd) -> Result<i32> {
    match cmd {
        MonitorCmd::Stats { window, json } => {
            let v: Value = c.get(&format!("/api/stats?window={}", crate::client::enc(&window))).await?;
            if json {
                println!("{}", serde_json::to_string_pretty(&v)?);
            } else {
                print!("{}", render_stats(&v));
            }
        }
        MonitorCmd::History { device, window, json } => {
            let v: Value = c.get(&format!("/api/devices/{}/history?window={}", crate::client::enc(&device), crate::client::enc(&window))).await?;
            if json {
                println!("{}", serde_json::to_string_pretty(&v)?);
            } else {
                print!("{}", render_history(&v));
            }
        }
        MonitorCmd::Alerts { cmd } => alerts(c, cmd).await?,
    }
    Ok(0)
}

async fn alerts(c: &Client, cmd: AlertsCmd) -> Result<()> {
    let path = "/api/settings/alerts";
    match cmd {
        AlertsCmd::Show => print!("{}", render_alerts(&c.get(path).await?)),
        AlertsCmd::Test => {
            let v: Value = c.post("/api/settings/alerts/test", &json!({})).await?;
            for r in v["results"].as_array().into_iter().flatten() {
                println!("{} {}", if r["ok"] == true { "ok    " } else { "FAILED" }, r["url"].as_str().unwrap_or("?"));
            }
        }
        other => {
            let mut cfg: Value = c.get(path).await?;
            match other {
                AlertsCmd::AddWebhook { url, kind } => {
                    let hooks = cfg["webhooks"].as_array_mut().ok_or_else(|| anyhow::anyhow!("unexpected settings"))?;
                    hooks.retain(|h| h["url"] != url.as_str());
                    hooks.push(json!({ "url": url, "kind": kind }));
                }
                AlertsCmd::RemoveWebhook { url } => {
                    let hooks = cfg["webhooks"].as_array_mut().ok_or_else(|| anyhow::anyhow!("unexpected settings"))?;
                    let before = hooks.len();
                    hooks.retain(|h| h["url"] != url.as_str());
                    if hooks.len() == before {
                        bail!("no such webhook");
                    }
                }
                AlertsCmd::Set {
                    offline_after_secs,
                    on_job_failed,
                    on_job_timeout,
                    on_memory_exceeded,
                    requeue_alert_attempts,
                    quiet_hours,
                    utc_offset_minutes,
                    no_quiet_hours,
                } => {
                    if let Some(v) = offline_after_secs {
                        cfg["device_offline_after_secs"] = json!(v);
                    }
                    if let Some(v) = on_job_failed {
                        cfg["on_job_failed"] = json!(v);
                    }
                    if let Some(v) = on_job_timeout {
                        cfg["on_job_timeout"] = json!(v);
                    }
                    if let Some(v) = on_memory_exceeded {
                        cfg["on_memory_exceeded"] = json!(v);
                    }
                    if let Some(v) = requeue_alert_attempts {
                        cfg["requeue_alert_attempts"] = json!(v);
                    }
                    if no_quiet_hours {
                        cfg["quiet_hours"] = Value::Null;
                    }
                    if let Some(q) = quiet_hours {
                        let (a, b) = parse_quiet(&q)?;
                        cfg["quiet_hours"] = json!({ "start_hour": a, "end_hour": b, "utc_offset_minutes": utc_offset_minutes });
                    }
                }
                AlertsCmd::Show | AlertsCmd::Test => unreachable!(),
            }
            let saved: Value = c.put(path, &cfg).await?;
            print!("{}", render_alerts(&saved));
        }
    }
    Ok(())
}

pub fn parse_quiet(s: &str) -> Result<(u8, u8)> {
    let (a, b) = s.split_once('-').ok_or_else(|| anyhow::anyhow!("quiet hours look like 22-7"))?;
    let a: u8 = a.trim().parse().map_err(|_| anyhow::anyhow!("bad start hour"))?;
    let b: u8 = b.trim().parse().map_err(|_| anyhow::anyhow!("bad end hour"))?;
    if a > 23 || b > 23 {
        bail!("hours are 0-23");
    }
    Ok((a, b))
}

// ----- rendering -------------------------------------------------------------------

const BARS: [char; 8] = ['▁', '▂', '▃', '▄', '▅', '▆', '▇', '█'];

/// Shrink to at most `width` points by averaging neighbours.
fn downsample(values: &[f64], width: usize) -> Vec<f64> {
    if values.len() <= width || width == 0 {
        return values.to_vec();
    }
    (0..width)
        .map(|i| {
            let a = i * values.len() / width;
            let b = ((i + 1) * values.len() / width).max(a + 1);
            values[a..b].iter().sum::<f64>() / (b - a) as f64
        })
        .collect()
}

/// A one-line chart. `max` fixes the scale (e.g. 100 for percentages);
/// otherwise the largest value is the top.
pub fn sparkline(values: &[f64], max: Option<f64>, width: usize) -> String {
    let v = downsample(values, width);
    let top = max.unwrap_or_else(|| v.iter().cloned().fold(0.0, f64::max));
    v.iter()
        .map(|x| {
            if top <= 0.0 {
                BARS[0]
            } else {
                BARS[((x / top).clamp(0.0, 1.0) * 7.0).round() as usize]
            }
        })
        .collect()
}

fn ms(v: &Value) -> String {
    match v.as_i64() {
        None => "-".into(),
        Some(m) if m < 1000 => format!("{m}ms"),
        Some(m) if m < 120_000 => format!("{:.1}s", m as f64 / 1000.0),
        Some(m) => format!("{:.1}m", m as f64 / 60_000.0),
    }
}

fn rate(v: &Value) -> String {
    v.as_f64().map(|r| format!("{:.0}%", r * 100.0)).unwrap_or_else(|| "-".into())
}

pub fn render_stats(v: &Value) -> String {
    let mut o = String::new();
    let hours = v["window_secs"].as_i64().unwrap_or(0) as f64 / 3600.0;
    o.push_str(&format!("Last {hours:.0}h: {} jobs, success rate {}\n", v["total"], rate(&v["success_rate"])));
    if let Some(m) = v["by_state"].as_object() {
        let parts: Vec<String> = m.iter().map(|(k, n)| format!("{k} {n}")).collect();
        if !parts.is_empty() {
            o.push_str(&format!("  {}\n", parts.join(", ")));
        }
    }
    o.push_str(&format!(
        "  duration   p50 {}  p95 {}\n  queue wait p50 {}  p95 {}\n",
        ms(&v["duration"]["p50_ms"]),
        ms(&v["duration"]["p95_ms"]),
        ms(&v["queue_wait"]["p50_ms"]),
        ms(&v["queue_wait"]["p95_ms"]),
    ));
    for (title, key) in [("By device", "by_device"), ("By kind", "by_kind")] {
        let rows = v[key].as_array().cloned().unwrap_or_default();
        if rows.is_empty() {
            continue;
        }
        o.push_str(&format!("\n{title}\n"));
        for g in rows {
            o.push_str(&format!(
                "  {:<22} {:>5} jobs  ok {:>4}  p50 {:>7}  p95 {:>7}  wait p95 {:>7}\n",
                g["name"].as_str().unwrap_or("?"),
                g["total"],
                rate(&g["success_rate"]),
                ms(&g["duration"]["p50_ms"]),
                ms(&g["duration"]["p95_ms"]),
                ms(&g["queue_wait"]["p95_ms"]),
            ));
        }
    }
    let fails = v["top_failures"].as_array().cloned().unwrap_or_default();
    if !fails.is_empty() {
        o.push_str("\nTop failures\n");
        for f in fails {
            o.push_str(&format!("  {:>4}x  {}\n", f["count"], f["reason"].as_str().unwrap_or("?")));
        }
    }
    o
}

pub fn render_history(v: &Value) -> String {
    let samples = v["samples"].as_array().cloned().unwrap_or_default();
    let name = v["name"].as_str().unwrap_or("?");
    let mut o = format!("{name}  ({} samples, {}s each, window {})\n", samples.len(), v["resolution_secs"], v["window"].as_str().unwrap_or("?"));
    if samples.is_empty() {
        o.push_str("  no samples yet\n");
        return o;
    }
    let col = |f: &dyn Fn(&Value) -> Option<f64>| -> Vec<f64> { samples.iter().filter_map(f).collect() };
    let cpu = col(&|s| s["cpu_usage"].as_f64());
    let mem = col(&|s| {
        let (t, a) = (s["mem_total_mb"].as_f64()?, s["mem_available_mb"].as_f64()?);
        (t > 0.0).then_some((t - a) / t * 100.0)
    });
    let jobs = col(&|s| s["running_jobs"].as_f64());
    let batt = col(&|s| s["battery_percent"].as_f64());
    let online = col(&|s| Some(if s["online"] == true { 1.0 } else { 0.0 }));
    let last = |v: &[f64]| v.last().copied().unwrap_or(0.0);
    let peak = |v: &[f64]| v.iter().cloned().fold(0.0, f64::max);
    o.push_str(&format!("  cpu     {}  now {:.0}%  peak {:.0}%\n", sparkline(&cpu, Some(100.0), 60), last(&cpu), peak(&cpu)));
    o.push_str(&format!("  mem     {}  now {:.0}%  peak {:.0}% used\n", sparkline(&mem, Some(100.0), 60), last(&mem), peak(&mem)));
    o.push_str(&format!("  jobs    {}  now {:.0}  peak {:.0}\n", sparkline(&jobs, None, 60), last(&jobs), peak(&jobs)));
    if !batt.is_empty() {
        o.push_str(&format!("  battery {}  now {:.0}%\n", sparkline(&batt, Some(100.0), 60), last(&batt)));
    }
    if online.iter().any(|x| *x < 0.5) {
        o.push_str(&format!("  online  {}  (low = offline)\n", sparkline(&online, Some(1.0), 60)));
    }
    o
}

pub fn render_alerts(v: &Value) -> String {
    let mut o = String::new();
    let hooks = v["webhooks"].as_array().cloned().unwrap_or_default();
    if hooks.is_empty() {
        o.push_str("No webhooks. Add one with: mito alerts add-webhook <url> [--kind ntfy]\n");
    }
    for h in &hooks {
        o.push_str(&format!("webhook  {:<8} {}\n", h["kind"].as_str().unwrap_or("json"), h["url"].as_str().unwrap_or("?")));
    }
    o.push_str(&format!(
        "device offline after {}s; job failed {}; timed out {}; memory exceeded {}; re-queued {}x\n",
        v["device_offline_after_secs"], v["on_job_failed"], v["on_job_timeout"], v["on_memory_exceeded"], v["requeue_alert_attempts"]
    ));
    if let Some(q) = v["quiet_hours"].as_object() {
        o.push_str(&format!("quiet hours {}-{} (UTC{:+}min)\n", q["start_hour"], q["end_hour"], q["utc_offset_minutes"].as_i64().unwrap_or(0)));
    }
    o
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sparkline_scales() {
        assert_eq!(sparkline(&[0.0, 50.0, 100.0], Some(100.0), 10), "▁▅█");
        assert_eq!(sparkline(&[0.0, 0.0], None, 10), "▁▁");
        assert_eq!(sparkline(&[], None, 10), "");
        assert_eq!(sparkline(&(0..100).map(|i| i as f64).collect::<Vec<_>>(), None, 10).chars().count(), 10);
    }

    #[test]
    fn quiet_hours_parse() {
        assert_eq!(parse_quiet("22-7").unwrap(), (22, 7));
        assert!(parse_quiet("25-1").is_err());
        assert!(parse_quiet("nope").is_err());
    }

    #[test]
    fn history_renders_lines() {
        let v = json!({"name":"a","window":"1h","resolution_secs":10,"samples":[
            {"cpu_usage":10.0,"mem_total_mb":1000,"mem_available_mb":500,"running_jobs":1,"online":true},
            {"cpu_usage":90.0,"mem_total_mb":1000,"mem_available_mb":100,"running_jobs":2,"online":false}]});
        let t = render_history(&v);
        assert!(t.contains("cpu") && t.contains("peak 90%") && t.contains("online"));
    }

    #[test]
    fn stats_render_handles_empty() {
        let t = render_stats(&json!({"window_secs": 86400, "total": 0, "by_state": {}, "success_rate": null,
            "duration": {"count":0}, "queue_wait": {"count":0}, "by_device": [], "by_kind": [], "top_failures": []}));
        assert!(t.contains("0 jobs") && t.contains("success rate -"));
    }
}
