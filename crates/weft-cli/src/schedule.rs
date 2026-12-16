//! `weft schedule ...`: friendly timing input, request building and listing.

use anyhow::{Result, bail};
use chrono::{DateTime, SecondsFormat, Utc};
use clap::Subcommand;
use serde_json::{Value, json};
use weft_proto::schedule::{Conditions, IfStillRunning, IfUnavailable, NewSchedule, Schedule, ScheduleKind, ScheduleRun};
use weft_proto::JobSpec;

use crate::client::Client;

/// How often to run: exactly one of these.
#[derive(clap::Args, Clone, Default)]
pub struct Timing {
    /// Five-field cron expression, e.g. "0 2 * * *".
    #[arg(long)]
    pub cron: Option<String>,
    /// Repeat every interval, e.g. 30m, 6h, 1d.
    #[arg(long)]
    pub every: Option<String>,
    /// Run once at a time: 2026-12-17T09:00 (in --tz) or RFC 3339.
    #[arg(long)]
    pub at: Option<String>,
    /// Run once after a delay, e.g. 20m.
    #[arg(long = "in")]
    pub after: Option<String>,
    /// IANA timezone for cron and local --at times (default: the coordinator's).
    #[arg(long)]
    pub tz: Option<String>,
}

/// Policies and conditions shared by `add` and `agent`.
#[derive(clap::Args, Clone, Default)]
pub struct Opts {
    /// A name for the schedule.
    #[arg(long)]
    pub name: Option<String>,
    /// Spread starts by up to this many seconds.
    #[arg(long)]
    pub jitter: Option<u64>,
    /// If the device is unavailable: skip, wait (default) or catch-up.
    #[arg(long = "if-unavailable")]
    pub if_unavailable: Option<String>,
    /// How long `wait` holds a run back, in seconds.
    #[arg(long = "wait-limit")]
    pub wait_limit: Option<u64>,
    /// If the previous run is still going: skip (default), queue or allow.
    #[arg(long = "if-running")]
    pub if_running: Option<String>,
    /// Only start while the target device is charging.
    #[arg(long = "only-when-charging")]
    pub only_when_charging: bool,
    /// Only start when the target device's battery is at least this percent.
    #[arg(long = "min-battery")]
    pub min_battery: Option<f32>,
}

#[derive(Subcommand)]
pub enum SchedCmd {
    /// Schedule a command: weft schedule add --cron "0 2 * * *" -d desktop -- cargo test
    Add {
        #[command(flatten)]
        timing: Timing,
        #[command(flatten)]
        opts: Opts,
        #[command(flatten)]
        place: crate::Place,
        #[arg(trailing_var_arg = true, required = true)]
        command: Vec<String>,
    },
    /// Schedule a coding agent: weft schedule agent --every 6h -d laptop --repo URL claude "triage issues"
    Agent {
        agent: String,
        prompt: String,
        #[command(flatten)]
        timing: Timing,
        #[command(flatten)]
        opts: Opts,
        #[command(flatten)]
        place: crate::Place,
        /// Extra arguments passed to the agent CLI.
        #[arg(last = true)]
        args: Vec<String>,
    },
    /// List schedules.
    List {
        #[arg(long)]
        json: bool,
    },
    /// Stop a schedule firing (keeps it).
    Pause { id: String },
    /// Start a paused or expired schedule again.
    Resume { id: String },
    /// Run once now, without changing the schedule.
    RunNow { id: String },
    /// Delete a schedule.
    Rm { id: String },
    /// Show what a schedule did each time it fired.
    Runs {
        id: String,
        #[arg(long, default_value_t = 20)]
        limit: usize,
    },
}

/// "20m", "1h30m", "90" (seconds) in ms.
pub fn parse_interval_ms(s: &str) -> Result<i64> {
    let s = s.trim();
    if let Ok(n) = s.parse::<i64>() {
        return Ok(n * 1000);
    }
    let (mut total, mut num) = (0i64, String::new());
    for ch in s.chars() {
        if ch.is_ascii_digit() {
            num.push(ch);
            continue;
        }
        let n: i64 = num.parse().map_err(|_| anyhow::anyhow!("bad interval '{s}' (try 20m, 6h, 1d)"))?;
        num.clear();
        total += n * match ch {
            's' => 1,
            'm' => 60,
            'h' => 3600,
            'd' => 86400,
            _ => bail!("bad interval unit '{ch}' in '{s}' (use s, m, h, d)"),
        };
    }
    if !num.is_empty() || total == 0 {
        bail!("bad interval '{s}' (try 20m, 6h, 1d)");
    }
    Ok(total * 1000)
}

/// Turn the friendly flags into the stored (kind, expr) pair.
pub fn timing_to_rule(t: &Timing, now_ms: i64) -> Result<(ScheduleKind, String)> {
    let given = [t.cron.is_some(), t.every.is_some(), t.at.is_some(), t.after.is_some()].iter().filter(|b| **b).count();
    if given != 1 {
        bail!("give exactly one of --cron, --every, --at, --in");
    }
    if let Some(c) = &t.cron {
        return Ok((ScheduleKind::Cron, c.clone()));
    }
    if let Some(e) = &t.every {
        parse_interval_ms(e)?;
        return Ok((ScheduleKind::Every, e.clone()));
    }
    if let Some(a) = &t.at {
        return Ok((ScheduleKind::At, a.clone()));
    }
    let after = parse_interval_ms(t.after.as_deref().unwrap_or_default())?;
    let when = DateTime::<Utc>::from_timestamp_millis(now_ms + after).ok_or_else(|| anyhow::anyhow!("time out of range"))?;
    Ok((ScheduleKind::At, when.to_rfc3339_opts(SecondsFormat::Secs, true)))
}

pub fn parse_unavailable(s: &str) -> Result<IfUnavailable> {
    Ok(match s {
        "skip" => IfUnavailable::Skip,
        "wait" => IfUnavailable::Wait,
        "catch-up" | "catch_up" => IfUnavailable::CatchUp,
        _ => bail!("--if-unavailable is skip, wait or catch-up"),
    })
}

pub fn parse_running(s: &str) -> Result<IfStillRunning> {
    Ok(match s {
        "skip" => IfStillRunning::Skip,
        "queue" => IfStillRunning::Queue,
        "allow" => IfStillRunning::Allow,
        _ => bail!("--if-running is skip, queue or allow"),
    })
}

/// The request body, tagged with where it came from.
pub fn build(spec: JobSpec, timing: &Timing, opts: &Opts, via: &str) -> Result<NewSchedule> {
    let (kind, expr) = timing_to_rule(timing, weft_proto::now_ms())?;
    Ok(NewSchedule {
        name: opts.name.clone(),
        spec,
        kind,
        expr,
        timezone: timing.tz.clone(),
        jitter_secs: opts.jitter,
        if_unavailable: opts.if_unavailable.as_deref().map(parse_unavailable).transpose()?,
        wait_limit_secs: opts.wait_limit,
        if_still_running: opts.if_running.as_deref().map(parse_running).transpose()?,
        conditions: Conditions { only_when_charging: opts.only_when_charging, min_battery: opts.min_battery },
        expires_ms: None,
        created_via: Some(via.into()),
        parent_job_id: std::env::var("WEFT_JOB_ID").ok().filter(|s| !s.is_empty()),
    })
}

pub fn fmt_time(ms: i64) -> String {
    DateTime::<Utc>::from_timestamp_millis(ms).map(|t| t.format("%Y-%m-%d %H:%MZ").to_string()).unwrap_or_else(|| "-".into())
}

fn state_str(s: &Schedule) -> String {
    let st = serde_json::to_value(s.state).ok().and_then(|v| v.as_str().map(str::to_string)).unwrap_or_default();
    match &s.pending_reason {
        Some(r) if s.pending_since_ms.is_some() => format!("{st} ({r})"),
        _ => st,
    }
}

fn rule(s: &Schedule) -> String {
    match s.kind {
        ScheduleKind::Cron => format!("cron {} [{}]", s.expr, s.timezone),
        ScheduleKind::Every => format!("every {}", s.expr),
        ScheduleKind::At => format!("at {}", s.expr),
    }
}

pub fn print_list(list: &[Schedule]) {
    println!("{:<13} {:<22} {:<28} {:<17} {:<9} {:<18} {:>5}  STATE", "ID", "NAME", "WHEN", "NEXT", "TARGET", "OWNER", "RUNS");
    for s in list {
        println!(
            "{:<13} {:<22} {:<28} {:<17} {:<9} {:<18} {:>5}  {}",
            s.id,
            crate::trunc(&s.name, 22),
            crate::trunc(&rule(s), 28),
            s.next_fire_ms.map(fmt_time).unwrap_or_else(|| "-".into()),
            crate::trunc(s.spec.placement.device.as_deref().unwrap_or("any"), 9),
            crate::trunc(&s.owner, 18),
            s.run_count,
            state_str(s)
        );
    }
}

pub fn print_runs(runs: &[ScheduleRun]) {
    for r in runs {
        println!(
            "{}  {:<8} {:<13} {}",
            fmt_time(r.fired_ms),
            r.outcome.as_str(),
            r.job_id.as_deref().unwrap_or("-"),
            r.reason.as_deref().unwrap_or("")
        );
    }
}

pub async fn dispatch(c: &Client, cmd: SchedCmd) -> Result<i32> {
    match cmd {
        SchedCmd::Add { timing, opts, place, command } => {
            let kind = if command.len() == 1 {
                weft_proto::JobKind::Shell { script: command[0].clone() }
            } else {
                weft_proto::JobKind::Command { program: command[0].clone(), args: command[1..].to_vec() }
            };
            let mut spec = JobSpec::new(kind);
            crate::apply(&mut spec, &place)?;
            created(c, build(spec, &timing, &opts, "cli")?).await
        }
        SchedCmd::Agent { agent, prompt, timing, opts, place, args } => {
            let req = weft_proto::AgentRequest {
                agent,
                prompt,
                args,
                device: None,
                repo: None,
                mem_mb: None,
                timeout_secs: None,
                env: Default::default(),
                unset_env: vec![],
            };
            let mut spec = req.into_spec();
            let default_mem = spec.resources.mem_mb;
            crate::apply(&mut spec, &place)?;
            if place.mem.is_none() {
                spec.resources.mem_mb = default_mem;
            }
            created(c, build(spec, &timing, &opts, "cli")?).await
        }
        SchedCmd::List { json } => {
            let list: Vec<Schedule> = c.get("/api/schedules").await?;
            if json {
                println!("{}", serde_json::to_string_pretty(&list)?);
            } else {
                print_list(&list);
            }
            Ok(0)
        }
        SchedCmd::Pause { id } => change(c, &id, "pause").await,
        SchedCmd::Resume { id } => change(c, &id, "resume").await,
        SchedCmd::RunNow { id } => {
            let v: Value = c.post(&format!("/api/schedules/{}/run-now", crate::client::enc(&id)), &json!({})).await?;
            println!("started job {}", v["job_id"].as_str().unwrap_or("?"));
            Ok(0)
        }
        SchedCmd::Rm { id } => {
            let _: Value = c.delete(&format!("/api/schedules/{}", crate::client::enc(&id))).await?;
            println!("deleted {id}");
            Ok(0)
        }
        SchedCmd::Runs { id, limit } => {
            let runs: Vec<ScheduleRun> = c.get(&format!("/api/schedules/{}/runs?limit={limit}", crate::client::enc(&id))).await?;
            print_runs(&runs);
            Ok(0)
        }
    }
}

async fn created(c: &Client, req: NewSchedule) -> Result<i32> {
    let s: Schedule = c.post("/api/schedules", &req).await?;
    println!("{} scheduled: {}; next run {}", s.id, rule(&s), s.next_fire_ms.map(fmt_time).unwrap_or_else(|| "-".into()));
    Ok(0)
}

async fn change(c: &Client, id: &str, verb: &str) -> Result<i32> {
    let s: Schedule = c.post(&format!("/api/schedules/{}/{verb}", crate::client::enc(id)), &json!({})).await?;
    println!("{} {}", s.id, state_str(&s));
    Ok(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn friendly_timing_maps_to_one_stored_rule() {
        let t = |f: fn(&mut Timing)| {
            let mut t = Timing::default();
            f(&mut t);
            timing_to_rule(&t, 1_000_000)
        };
        assert_eq!(t(|t| t.cron = Some("0 2 * * *".into())).unwrap(), (ScheduleKind::Cron, "0 2 * * *".into()));
        assert_eq!(t(|t| t.every = Some("6h".into())).unwrap(), (ScheduleKind::Every, "6h".into()));
        assert_eq!(t(|t| t.at = Some("2026-12-17T09:00".into())).unwrap().0, ScheduleKind::At);
        let (k, e) = t(|t| t.after = Some("20m".into())).unwrap();
        assert_eq!(k, ScheduleKind::At);
        assert_eq!(e, "1970-01-01T00:36:40Z"); // 1_000_000 ms + 20 min
        assert!(t(|_| {}).is_err());
        assert!(t(|t| {
            t.cron = Some("* * * * *".into());
            t.every = Some("1h".into());
        })
        .is_err());
        assert!(t(|t| t.every = Some("soon".into())).is_err());
    }
}
