//! Scheduled jobs: store, timer task, firing policies and HTTP handlers.
//!
//! See `docs/scheduling.md`. The coordinator is the clock: schedules live in
//! SQLite (their own connection to the same file) and the timer task submits
//! the stored spec through `Coordinator::submit` when they come due.
//!
//! The policy decisions ([`decide_fire`], [`decide_pending`], [`target_status`],
//! [`guard_rails`]) are pure functions of `now` and facts, so they are tested
//! without a clock or a cluster. The timer itself takes a [`Clock`] and a
//! [`Host`] so restart and firing behaviour is tested deterministically.

use std::path::Path;
use std::sync::atomic::{AtomicI64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use anyhow::{Context, Result};
use axum::extract::{Path as UrlPath, Query, State};
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Extension, Json, Router};
use rusqlite::{Connection, OptionalExtension, params};
use serde::Deserialize;
use serde_json::json;
use tokio::sync::Notify;
use tracing::{info, warn};
use mito_proto::schedule::*;
use mito_proto::{DeviceView, JobKind, JobSpec, Placement, Role, new_id};

use crate::cron;
use crate::state::Coordinator;

// ---------------------------------------------------------------------------
// Clock and host
// ---------------------------------------------------------------------------

pub trait Clock: Send + Sync {
    fn now_ms(&self) -> i64;
}

pub struct SystemClock;

impl Clock for SystemClock {
    fn now_ms(&self) -> i64 {
        mito_proto::now_ms()
    }
}

/// A clock tests move by hand.
pub struct ManualClock(AtomicI64);

impl ManualClock {
    pub fn new(ms: i64) -> Arc<ManualClock> {
        Arc::new(ManualClock(AtomicI64::new(ms)))
    }
    pub fn set(&self, ms: i64) {
        self.0.store(ms, Ordering::SeqCst);
    }
    pub fn advance(&self, ms: i64) {
        self.0.fetch_add(ms, Ordering::SeqCst);
    }
}

impl Clock for ManualClock {
    fn now_ms(&self) -> i64 {
        self.0.load(Ordering::SeqCst)
    }
}

/// What the timer needs from the rest of the coordinator.
pub trait Host {
    fn devices(&self) -> Vec<DeviceView>;
    /// Submit a job; returns its id.
    fn submit(&self, spec: JobSpec) -> Result<String>;
    /// Is this job known and not finished?
    fn job_active(&self, id: &str) -> bool;
}

impl Host for Coordinator {
    fn devices(&self) -> Vec<DeviceView> {
        Coordinator::devices(self)
    }
    fn submit(&self, spec: JobSpec) -> Result<String> {
        Coordinator::submit(self, spec).map(|j| j.id)
    }
    fn job_active(&self, id: &str) -> bool {
        self.job(id).is_some_and(|j| !j.state.is_terminal())
    }
}

// ---------------------------------------------------------------------------
// Errors and callers
// ---------------------------------------------------------------------------

#[derive(Debug)]
pub enum SchedErr {
    Bad(String),
    Forbidden(String),
    Limit(String),
    NotFound,
}

impl std::fmt::Display for SchedErr {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            SchedErr::Bad(m) | SchedErr::Forbidden(m) | SchedErr::Limit(m) => f.write_str(m),
            SchedErr::NotFound => f.write_str("no such schedule"),
        }
    }
}

impl std::error::Error for SchedErr {}

impl From<anyhow::Error> for SchedErr {
    fn from(e: anyhow::Error) -> Self {
        SchedErr::Bad(format!("{e:#}"))
    }
}

impl From<rusqlite::Error> for SchedErr {
    fn from(e: rusqlite::Error) -> Self {
        SchedErr::Bad(format!("database error: {e}"))
    }
}

impl IntoResponse for SchedErr {
    fn into_response(self) -> Response {
        let code = match self {
            SchedErr::Bad(_) => StatusCode::BAD_REQUEST,
            SchedErr::Forbidden(_) => StatusCode::FORBIDDEN,
            SchedErr::Limit(_) => StatusCode::TOO_MANY_REQUESTS,
            SchedErr::NotFound => StatusCode::NOT_FOUND,
        };
        (code, Json(json!({ "error": self.to_string() }))).into_response()
    }
}

/// Who is calling. `owner` is a plain string (`<role>:<token fingerprint>`)
/// so it can become a token id later without a schema change.
#[derive(Clone, Debug)]
pub struct Caller {
    pub admin: bool,
    pub owner: String,
}

impl Caller {
    pub fn can_manage(&self, s: &Schedule) -> bool {
        self.admin || s.owner == self.owner
    }

    fn check(&self, s: &Schedule) -> Result<(), SchedErr> {
        if self.can_manage(s) { Ok(()) } else { Err(SchedErr::Forbidden("this schedule belongs to another token".into())) }
    }
}

fn fingerprint(token: &str) -> String {
    // FNV-1a: stable across runs and builds, unlike DefaultHasher.
    let mut h: u64 = 0xcbf29ce484222325;
    for b in token.bytes() {
        h ^= b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    format!("{:08x}", (h >> 16) as u32)
}

// ---------------------------------------------------------------------------
// Pure policy
// ---------------------------------------------------------------------------

/// A fire that is more than this late was missed (coordinator down, clock
/// jump), not merely delayed by the timer.
pub const LATE_GRACE_MS: i64 = 30_000;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Decision {
    Start,
    Skip(String),
    Missed(String),
    /// Hold the run back and retry on later ticks.
    Defer(String),
}

/// Facts about the world at decision time.
#[derive(Debug, Clone)]
pub struct Facts {
    pub now: i64,
    /// `Err(reason)` when the target device is unavailable or fails a condition.
    pub target: Result<(), String>,
    pub previous_running: bool,
    pub has_pending: bool,
}

/// Is there a device that can take this schedule's job right now?
pub fn target_status(placement: &Placement, cond: &Conditions, devices: &[DeviceView]) -> Result<(), String> {
    let constrained = placement.device.is_some() || placement.platform.is_some() || !placement.tags.is_empty();
    if !constrained && cond.is_empty() {
        return Ok(());
    }
    let matching: Vec<&DeviceView> = devices
        .iter()
        .filter(|d| match &placement.device {
            Some(n) => &d.info.device_id == n || d.info.name.eq_ignore_ascii_case(n),
            None => true,
        })
        .filter(|d| placement.platform.is_none_or(|p| d.info.platform == p))
        .filter(|d| placement.tags.iter().all(|t| d.info.tags.contains(t)))
        .collect();
    let label = placement.device.clone().unwrap_or_else(|| "a matching device".into());
    if matching.is_empty() {
        return Err(format!("waiting for {label} to appear"));
    }
    let online: Vec<&&DeviceView> = matching.iter().filter(|d| d.online && !d.draining && d.resources.accepting).collect();
    if online.is_empty() {
        return Err(format!("waiting for {label} to come online"));
    }
    let mut why = String::new();
    for d in online {
        let b = d.resources.battery.as_ref();
        if cond.only_when_charging && b.is_some_and(|b| !b.charging) {
            why = format!("waiting for {} to charge", d.info.name);
            continue;
        }
        if let (Some(min), Some(b)) = (cond.min_battery, b)
            && b.percent < min
        {
            why = format!("waiting for {} battery to reach {min:.0}%", d.info.name);
            continue;
        }
        return Ok(());
    }
    Err(why)
}

/// A new fire has come due. `due_ms` is when it was supposed to fire.
pub fn decide_fire(s: &Schedule, due_ms: i64, f: &Facts) -> Decision {
    let late = f.now - due_ms;
    if late > LATE_GRACE_MS {
        match s.if_unavailable {
            IfUnavailable::Skip => return Decision::Missed("the coordinator was not running at fire time".into()),
            IfUnavailable::Wait if late > s.wait_limit_secs as i64 * 1000 => {
                return Decision::Missed(format!("missed by {}s while the coordinator was down, past the wait limit", late / 1000));
            }
            _ => {}
        }
    }
    if f.has_pending {
        return Decision::Skip("an earlier run is still waiting to start".into());
    }
    if let Err(why) = &f.target {
        return match s.if_unavailable {
            IfUnavailable::Skip => Decision::Skip(why.clone()),
            IfUnavailable::Wait | IfUnavailable::CatchUp => Decision::Defer(why.clone()),
        };
    }
    if f.previous_running {
        return match s.if_still_running {
            IfStillRunning::Skip => Decision::Skip("the previous run is still running".into()),
            IfStillRunning::Queue => Decision::Defer("waiting for the previous run to finish".into()),
            IfStillRunning::Allow => Decision::Start,
        };
    }
    Decision::Start
}

/// A held-back run: start it, give up on it, or keep waiting (`Defer`).
pub fn decide_pending(s: &Schedule, since_ms: i64, f: &Facts) -> Decision {
    let waited = f.now - since_ms;
    if s.if_unavailable != IfUnavailable::CatchUp && waited > s.wait_limit_secs as i64 * 1000 {
        let what = s.pending_reason.clone().unwrap_or_else(|| "its turn".into());
        return Decision::Missed(format!("gave up after {}s ({what})", waited / 1000));
    }
    if let Err(why) = &f.target {
        return match s.if_unavailable {
            IfUnavailable::Skip => Decision::Skip(why.clone()),
            _ => Decision::Defer(why.clone()),
        };
    }
    if f.previous_running && s.if_still_running != IfStillRunning::Allow {
        return Decision::Defer("waiting for the previous run to finish".into());
    }
    Decision::Start
}

/// Server-side limits. `owner_active` counts the owner's other active
/// schedules. The cap applies to everyone; the rest to `mcp` schedules.
pub fn guard_rails(s: &Schedule, owner_active: usize, now: i64) -> Result<(), SchedErr> {
    if owner_active >= MAX_ACTIVE_PER_OWNER {
        return Err(SchedErr::Limit(format!("{} already has {MAX_ACTIVE_PER_OWNER} active schedules; remove one first", s.owner)));
    }
    if s.created_via != "mcp" {
        return Ok(());
    }
    if s.depth > MAX_DEPTH {
        return Err(SchedErr::Limit(format!("schedules made by scheduled agents may nest at most {MAX_DEPTH} deep")));
    }
    if s.kind != ScheduleKind::At {
        let gap = cron::min_gap_ms(s.kind, &s.expr, &s.timezone, s.created_ms, now, 10)?;
        if gap.is_some_and(|g| g < MCP_MIN_INTERVAL_SECS as i64 * 1000) {
            return Err(SchedErr::Limit(format!("agents may repeat at most every {} minutes", MCP_MIN_INTERVAL_SECS / 60)));
        }
        match s.expires_ms {
            Some(e) if e <= now + MCP_EXPIRY_MS => {}
            _ => return Err(SchedErr::Limit("a repeating agent schedule must expire within 30 days".into())),
        }
    }
    Ok(())
}

fn jitter_ms(id: &str, nominal: i64, jitter_secs: u64) -> i64 {
    if jitter_secs == 0 {
        return 0;
    }
    let mut h: u64 = 0xcbf29ce484222325;
    for b in id.bytes().chain(nominal.to_le_bytes()) {
        h ^= b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    (h % (jitter_secs * 1000 + 1)) as i64
}

/// The next fire (with jitter) strictly after `after_ms`.
pub fn compute_next(s: &Schedule, after_ms: i64) -> Result<Option<i64>> {
    Ok(cron::next_fire(s.kind, &s.expr, &s.timezone, s.created_ms, after_ms)?.map(|t| t + jitter_ms(&s.id, t, s.jitter_secs)))
}

// ---------------------------------------------------------------------------
// Store and timer
// ---------------------------------------------------------------------------

const SCHEMA: &str = r#"
CREATE TABLE IF NOT EXISTS schedules (
    id TEXT PRIMARY KEY,
    owner TEXT NOT NULL,
    state TEXT NOT NULL,
    next_fire_ms INTEGER,
    body TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS schedules_owner ON schedules(owner);
CREATE TABLE IF NOT EXISTS schedule_runs (
    schedule_id TEXT NOT NULL,
    fired_ms INTEGER NOT NULL,
    job_id TEXT,
    outcome TEXT NOT NULL,
    reason TEXT,
    depth INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS schedule_runs_sched ON schedule_runs(schedule_id, fired_ms);
CREATE INDEX IF NOT EXISTS schedule_runs_job ON schedule_runs(job_id);
"#;

pub struct Schedules {
    conn: Mutex<Connection>,
    clock: Arc<dyn Clock>,
    /// Wakes the timer when schedules change.
    pub changed: Notify,
}

fn state_str(s: ScheduleState) -> &'static str {
    match s {
        ScheduleState::Active => "active",
        ScheduleState::Paused => "paused",
        ScheduleState::Done => "done",
        ScheduleState::Expired => "expired",
    }
}

impl Schedules {
    /// Open the schedule tables in the coordinator's database file (or a
    /// private in-memory one).
    /// Rows this connection changed (for the standby's freshness check).
    pub fn change_count(&self) -> u64 {
        self.conn.lock().map(|c| c.total_changes()).unwrap_or(0)
    }

    pub fn open(path: Option<&Path>) -> Result<Schedules> {
        Self::open_with_clock(path, Arc::new(SystemClock))
    }

    pub fn open_with_clock(path: Option<&Path>, clock: Arc<dyn Clock>) -> Result<Schedules> {
        let conn = match path {
            Some(p) => {
                let c = Connection::open(p).context("open schedules db")?;
                c.busy_timeout(Duration::from_secs(5))?;
                c
            }
            None => Connection::open_in_memory()?,
        };
        conn.execute_batch(SCHEMA)?;
        Ok(Schedules { conn: Mutex::new(conn), clock, changed: Notify::new() })
    }

    fn lock(&self) -> MutexGuard<'_, Connection> {
        self.conn.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn now(&self) -> i64 {
        self.clock.now_ms()
    }

    fn load(conn: &Connection, id: &str) -> Result<Option<Schedule>, SchedErr> {
        let body: Option<String> = conn.query_row("SELECT body FROM schedules WHERE id = ?1", [id], |r| r.get(0)).optional()?;
        body.map(|b| serde_json::from_str(&b).map_err(|e| SchedErr::Bad(e.to_string()))).transpose()
    }

    fn load_req(conn: &Connection, id: &str) -> Result<Schedule, SchedErr> {
        Self::load(conn, id)?.ok_or(SchedErr::NotFound)
    }

    fn save(conn: &Connection, s: &Schedule) -> Result<(), SchedErr> {
        let body = serde_json::to_string(s).map_err(|e| SchedErr::Bad(e.to_string()))?;
        conn.execute(
            "INSERT OR REPLACE INTO schedules (id, owner, state, next_fire_ms, body) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![s.id, s.owner, state_str(s.state), s.next_fire_ms, body],
        )?;
        Ok(())
    }

    fn record(conn: &Connection, s: &Schedule, fired_ms: i64, job_id: Option<&str>, outcome: RunOutcome, reason: Option<&str>) {
        let r = conn.execute(
            "INSERT INTO schedule_runs (schedule_id, fired_ms, job_id, outcome, reason, depth) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![s.id, fired_ms, job_id, outcome.as_str(), reason, s.depth],
        );
        if let Err(e) = r {
            warn!(schedule = %s.id, "could not record a run: {e}");
        }
    }

    pub fn get(&self, id: &str) -> Result<Schedule, SchedErr> {
        Self::load_req(&self.lock(), id)
    }

    pub fn list(&self) -> Result<Vec<Schedule>, SchedErr> {
        let conn = self.lock();
        let mut stmt = conn.prepare("SELECT body FROM schedules")?;
        let mut v: Vec<Schedule> =
            stmt.query_map([], |r| r.get::<_, String>(0))?.filter_map(|b| b.ok().and_then(|b| serde_json::from_str(&b).ok())).collect();
        v.sort_by(|a, b| a.created_ms.cmp(&b.created_ms).then(a.id.cmp(&b.id)));
        Ok(v)
    }

    /// Newest first.
    pub fn runs(&self, id: &str, limit: usize) -> Result<Vec<ScheduleRun>, SchedErr> {
        let conn = self.lock();
        let mut stmt = conn.prepare(
            "SELECT schedule_id, fired_ms, job_id, outcome, reason FROM schedule_runs WHERE schedule_id = ?1 ORDER BY fired_ms DESC, rowid DESC LIMIT ?2",
        )?;
        let rows = stmt.query_map(params![id, limit as i64], |r| {
            let outcome: String = r.get(3)?;
            Ok(ScheduleRun {
                schedule_id: r.get(0)?,
                fired_ms: r.get(1)?,
                job_id: r.get(2)?,
                outcome: match outcome.as_str() {
                    "started" => RunOutcome::Started,
                    "missed" => RunOutcome::Missed,
                    _ => RunOutcome::Skipped,
                },
                reason: r.get(4)?,
            })
        })?;
        Ok(rows.filter_map(|r| r.ok()).collect())
    }

    fn last_started_job(conn: &Connection, id: &str) -> Option<String> {
        conn.query_row(
            "SELECT job_id FROM schedule_runs WHERE schedule_id = ?1 AND outcome = 'started' AND job_id IS NOT NULL ORDER BY fired_ms DESC, rowid DESC LIMIT 1",
            [id],
            |r| r.get(0),
        )
        .optional()
        .ok()
        .flatten()
    }

    /// Depth of the schedule that started `job_id` (survives deletion of the schedule).
    fn depth_of_job(conn: &Connection, job_id: &str) -> Option<u32> {
        conn.query_row("SELECT depth FROM schedule_runs WHERE job_id = ?1 LIMIT 1", [job_id], |r| r.get(0)).optional().ok().flatten()
    }

    fn active_count(conn: &Connection, owner: &str) -> usize {
        conn.query_row("SELECT COUNT(*) FROM schedules WHERE owner = ?1 AND state = 'active'", [owner], |r| r.get::<_, i64>(0)).unwrap_or(0) as usize
    }

    // ----- create / change --------------------------------------------------

    pub fn create(&self, req: NewSchedule, caller: &Caller) -> Result<Schedule, SchedErr> {
        let now = self.now();
        let conn = self.lock();
        let s = build(req, caller, now, |parent| Self::depth_of_job(&conn, parent))?;
        guard_rails(&s, Self::active_count(&conn, &s.owner), now)?;
        Self::save(&conn, &s)?;
        drop(conn);
        info!(schedule = %s.id, owner = %s.owner, kind = ?s.kind, expr = %s.expr, "schedule created");
        self.changed.notify_one();
        Ok(s)
    }

    pub fn patch(&self, id: &str, p: SchedulePatch, caller: &Caller) -> Result<Schedule, SchedErr> {
        let now = self.now();
        let conn = self.lock();
        let mut s = Self::load_req(&conn, id)?;
        caller.check(&s)?;
        let timing = p.kind.is_some() || p.expr.is_some() || p.timezone.is_some() || p.jitter_secs.is_some();
        if let Some(v) = p.name {
            s.name = v;
        }
        if let Some(v) = p.kind {
            s.kind = v;
        }
        if let Some(v) = p.expr {
            s.expr = v;
        }
        if let Some(v) = p.timezone {
            s.timezone = v;
        }
        if let Some(v) = p.jitter_secs {
            s.jitter_secs = v;
        }
        if let Some(v) = p.if_unavailable {
            s.if_unavailable = v;
        }
        if let Some(v) = p.wait_limit_secs {
            s.wait_limit_secs = v;
        }
        if let Some(v) = p.if_still_running {
            s.if_still_running = v;
        }
        if let Some(v) = p.conditions {
            s.conditions = v;
        }
        if let Some(v) = p.expires_ms {
            s.expires_ms = Some(v);
        }
        cron::validate(s.kind, &s.expr, &s.timezone)?;
        s.updated_ms = now;
        if timing && s.state == ScheduleState::Active {
            s.next_fire_ms = compute_next(&s, now)?;
            if s.next_fire_ms.is_none() {
                return Err(SchedErr::Bad("that time is already in the past".into()));
            }
        }
        let others = Self::active_count(&conn, &s.owner).saturating_sub(usize::from(s.state == ScheduleState::Active));
        guard_rails(&s, others, now)?;
        Self::save(&conn, &s)?;
        drop(conn);
        self.changed.notify_one();
        Ok(s)
    }

    pub fn pause(&self, id: &str, caller: &Caller) -> Result<Schedule, SchedErr> {
        let now = self.now();
        let conn = self.lock();
        let mut s = Self::load_req(&conn, id)?;
        caller.check(&s)?;
        if s.state == ScheduleState::Active {
            s.state = ScheduleState::Paused;
            s.next_fire_ms = None;
            s.pending_since_ms = None;
            s.pending_reason = None;
            s.updated_ms = now;
            Self::save(&conn, &s)?;
        }
        Ok(s)
    }

    /// Resume a paused schedule, or renew an expired one. Never replays what
    /// was missed while paused.
    pub fn resume(&self, id: &str, caller: &Caller) -> Result<Schedule, SchedErr> {
        let now = self.now();
        let conn = self.lock();
        let mut s = Self::load_req(&conn, id)?;
        caller.check(&s)?;
        match s.state {
            ScheduleState::Active => return Ok(s),
            ScheduleState::Done => return Err(SchedErr::Bad("this one-shot schedule already ran".into())),
            ScheduleState::Paused | ScheduleState::Expired => {}
        }
        if s.expires_ms.is_some() && (s.state == ScheduleState::Expired || s.expires_ms.is_some_and(|e| e <= now)) {
            s.expires_ms = Some(now + MCP_EXPIRY_MS);
        }
        s.next_fire_ms = compute_next(&s, now)?;
        if s.next_fire_ms.is_none() {
            return Err(SchedErr::Bad("that time is already in the past".into()));
        }
        guard_rails(&s, Self::active_count(&conn, &s.owner), now)?;
        s.state = ScheduleState::Active;
        s.updated_ms = now;
        Self::save(&conn, &s)?;
        drop(conn);
        self.changed.notify_one();
        Ok(s)
    }

    pub fn delete(&self, id: &str, caller: &Caller) -> Result<(), SchedErr> {
        let conn = self.lock();
        let s = Self::load_req(&conn, id)?;
        caller.check(&s)?;
        conn.execute("DELETE FROM schedules WHERE id = ?1", [id])?;
        // Run rows stay: they carry the depth of jobs this schedule started.
        Ok(())
    }

    /// Start one run now, outside the timing rule. Does not move the next fire.
    pub fn run_now(&self, id: &str, caller: &Caller, host: &dyn Host) -> Result<String, SchedErr> {
        let now = self.now();
        let conn = self.lock();
        let mut s = Self::load_req(&conn, id)?;
        caller.check(&s)?;
        let job = Self::start(&conn, &mut s, host, now, Some("run now"))?;
        Self::save(&conn, &s)?;
        Ok(job)
    }

    /// Submit the stored spec as a job and record the run.
    fn start(conn: &Connection, s: &mut Schedule, host: &dyn Host, now: i64, why: Option<&str>) -> Result<String, SchedErr> {
        let mut spec = s.spec.clone();
        spec.env.insert(SCHEDULE_ENV.into(), s.id.clone());
        if spec.name.is_none() {
            spec.name = Some(format!("schedule: {}", s.name));
        }
        let job_id = host.submit(spec).map_err(|e| SchedErr::Bad(format!("could not submit: {e:#}")))?;
        Self::record(conn, s, now, Some(&job_id), RunOutcome::Started, why);
        s.last_fire_ms = Some(now);
        s.run_count += 1;
        s.pending_since_ms = None;
        s.pending_reason = None;
        info!(schedule = %s.id, job = %job_id, "schedule fired");
        Ok(job_id)
    }

    // ----- the timer ----------------------------------------------------------

    /// One pass at the clock's `now`: expire, resolve held-back runs, fire what
    /// is due. Safe to call as often as you like.
    pub fn tick(&self, host: &dyn Host) {
        let now = self.now();
        let ids: Vec<String> = match self.list() {
            Ok(v) => v.into_iter().filter(|s| s.state == ScheduleState::Active).map(|s| s.id).collect(),
            Err(e) => {
                warn!("schedules: cannot list: {e}");
                return;
            }
        };
        if ids.is_empty() {
            return;
        }
        let devices = host.devices();
        for id in ids {
            let conn = self.lock();
            let Ok(Some(mut s)) = Self::load(&conn, &id) else { continue };
            if s.state != ScheduleState::Active {
                continue;
            }
            if let Err(e) = Self::step(&conn, &mut s, host, &devices, now) {
                warn!(schedule = %id, "schedule step failed: {e}");
            }
            let _ = Self::save(&conn, &s);
        }
    }

    fn facts(conn: &Connection, s: &Schedule, host: &dyn Host, devices: &[DeviceView], now: i64) -> Facts {
        Facts {
            now,
            target: target_status(&s.spec.placement, &s.conditions, devices),
            previous_running: Self::last_started_job(conn, &s.id).is_some_and(|j| host.job_active(&j)),
            has_pending: s.pending_since_ms.is_some(),
        }
    }

    fn apply(conn: &Connection, s: &mut Schedule, host: &dyn Host, d: Decision, due: i64, now: i64) {
        let resolved = |s: &mut Schedule, outcome: RunOutcome, r: &str| {
            Self::record(conn, s, due, None, outcome, Some(r));
            s.pending_since_ms = None;
            s.pending_reason = None;
        };
        match d {
            Decision::Start => {
                if let Err(e) = Self::start(conn, s, host, now, None) {
                    resolved(s, RunOutcome::Skipped, &e.to_string());
                }
            }
            Decision::Skip(r) => resolved(s, RunOutcome::Skipped, &r),
            Decision::Missed(r) => resolved(s, RunOutcome::Missed, &r),
            Decision::Defer(r) => {
                s.pending_since_ms.get_or_insert(due);
                s.pending_reason = Some(r);
            }
        }
    }

    fn step(conn: &Connection, s: &mut Schedule, host: &dyn Host, devices: &[DeviceView], now: i64) -> Result<(), SchedErr> {
        if s.expires_ms.is_some_and(|e| e <= now) && s.kind != ScheduleKind::At {
            s.state = ScheduleState::Expired;
            s.next_fire_ms = None;
            s.pending_since_ms = None;
            s.pending_reason = None;
            info!(schedule = %s.id, "schedule expired");
            return Ok(());
        }
        if let Some(since) = s.pending_since_ms {
            let f = Self::facts(conn, s, host, devices, now);
            let d = decide_pending(s, since, &f);
            Self::apply(conn, s, host, d, since, now);
        }
        if let Some(due) = s.next_fire_ms.filter(|t| *t <= now) {
            // Advance first: the next fire is after now, never a backlog.
            s.next_fire_ms = compute_next(s, now)?;
            let f = Self::facts(conn, s, host, devices, now);
            let d = decide_fire(s, due, &f);
            Self::apply(conn, s, host, d, due, now);
        }
        if s.kind == ScheduleKind::At && s.next_fire_ms.is_none() && s.pending_since_ms.is_none() {
            s.state = ScheduleState::Done;
        }
        s.updated_ms = now;
        Ok(())
    }

    /// The earliest upcoming fire, for the timer's sleep.
    fn next_wakeup(&self) -> Option<i64> {
        self.list().ok()?.into_iter().filter(|s| s.state == ScheduleState::Active).filter_map(|s| s.next_fire_ms).min()
    }
}

/// Build a schedule from a request (no I/O besides the parent-depth lookup).
fn build(req: NewSchedule, caller: &Caller, now: i64, parent_depth: impl Fn(&str) -> Option<u32>) -> Result<Schedule, SchedErr> {
    let timezone = req.timezone.clone().unwrap_or_else(cron::default_timezone);
    cron::validate(req.kind, &req.expr, &timezone)?;
    let via = req.created_via.clone().unwrap_or_else(|| "api".into());
    let mut spec = req.spec;
    if matches!(spec.kind, JobKind::Agent { .. }) && spec.limits.timeout_secs.is_none() {
        spec.limits.timeout_secs = Some(AGENT_DEFAULT_TIMEOUT_SECS);
    }
    let depth = match req.parent_job_id.as_deref().and_then(&parent_depth) {
        Some(d) => d + 1,
        None if via == "mcp" => 1,
        None => 0,
    };
    let repeating = req.kind != ScheduleKind::At;
    let agent_made = via == "mcp" && repeating;
    let expires_ms = match req.expires_ms {
        Some(e) if agent_made => Some(e.min(now + MCP_EXPIRY_MS)),
        None if agent_made => Some(now + MCP_EXPIRY_MS),
        e => e.filter(|_| repeating),
    };
    let name = req.name.unwrap_or_else(|| spec.name.clone().unwrap_or_else(|| spec.kind.summary().chars().take(40).collect()));
    let mut s = Schedule {
        id: new_id(),
        name,
        owner: caller.owner.clone(),
        created_via: via,
        created_ms: now,
        updated_ms: now,
        spec,
        kind: req.kind,
        expr: req.expr,
        timezone,
        jitter_secs: req.jitter_secs.unwrap_or(0),
        if_unavailable: req.if_unavailable.unwrap_or_default(),
        wait_limit_secs: req.wait_limit_secs.unwrap_or(if repeating { 3600 } else { 86_400 }),
        if_still_running: req.if_still_running.unwrap_or_default(),
        conditions: req.conditions,
        state: ScheduleState::Active,
        next_fire_ms: None,
        last_fire_ms: None,
        expires_ms,
        depth,
        parent_job_id: req.parent_job_id,
        run_count: 0,
        pending_since_ms: None,
        pending_reason: None,
    };
    s.next_fire_ms = compute_next(&s, now)?;
    if s.next_fire_ms.is_none() {
        return Err(SchedErr::Bad("that time is already in the past".into()));
    }
    Ok(s)
}

/// The timer task: tick, then sleep until the next fire or a change.
pub async fn run(c: Arc<Coordinator>) {
    loop {
        let c2 = c.clone();
        let _ = tokio::task::spawn_blocking(move || c2.schedules.tick(&*c2)).await;
        let now = c.schedules.now();
        let ms = c.schedules.next_wakeup().map(|t| (t - now).clamp(50, 5_000)).unwrap_or(5_000) as u64;
        tokio::select! {
            _ = tokio::time::sleep(Duration::from_millis(ms)) => {}
            _ = c.schedules.changed.notified() => {}
        }
    }
}

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------

type Shared = Arc<Coordinator>;

/// Routes under `/api/schedules`. Merge into the authenticated router: the
/// handlers read the `Role` the auth middleware inserts.
pub fn router() -> Router<Shared> {
    Router::new()
        .route("/api/schedules", get(list).post(create))
        .route("/api/schedules/{id}", get(show).patch(patch).delete(remove))
        .route("/api/schedules/{id}/pause", post(pause))
        .route("/api/schedules/{id}/resume", post(resume))
        .route("/api/schedules/{id}/run-now", post(run_now))
        .route("/api/schedules/{id}/runs", get(runs))
}

#[derive(Deserialize)]
struct Q {
    token: Option<String>,
    limit: Option<usize>,
}

fn caller(role: Role, headers: &HeaderMap, q: &Q) -> Caller {
    let token = headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .map(str::to_string)
        .or_else(|| q.token.clone())
        .unwrap_or_default();
    Caller { admin: role == Role::Admin, owner: format!("{}:{}", role.as_str(), fingerprint(token.trim())) }
}

type R<T> = Result<Json<T>, SchedErr>;

async fn list(State(c): State<Shared>) -> R<Vec<Schedule>> {
    Ok(Json(c.schedules.list()?))
}

async fn show(State(c): State<Shared>, UrlPath(id): UrlPath<String>) -> R<Schedule> {
    Ok(Json(c.schedules.get(&id)?))
}

async fn create(State(c): State<Shared>, Extension(role): Extension<Role>, headers: HeaderMap, Query(q): Query<Q>, Json(req): Json<NewSchedule>) -> R<Schedule> {
    Ok(Json(c.schedules.create(req, &caller(role, &headers, &q))?))
}

async fn patch(
    State(c): State<Shared>,
    Extension(role): Extension<Role>,
    headers: HeaderMap,
    Query(q): Query<Q>,
    UrlPath(id): UrlPath<String>,
    Json(p): Json<SchedulePatch>,
) -> R<Schedule> {
    Ok(Json(c.schedules.patch(&id, p, &caller(role, &headers, &q))?))
}

async fn remove(State(c): State<Shared>, Extension(role): Extension<Role>, headers: HeaderMap, Query(q): Query<Q>, UrlPath(id): UrlPath<String>) -> R<serde_json::Value> {
    c.schedules.delete(&id, &caller(role, &headers, &q))?;
    Ok(Json(json!({ "deleted": id })))
}

async fn pause(State(c): State<Shared>, Extension(role): Extension<Role>, headers: HeaderMap, Query(q): Query<Q>, UrlPath(id): UrlPath<String>) -> R<Schedule> {
    Ok(Json(c.schedules.pause(&id, &caller(role, &headers, &q))?))
}

async fn resume(State(c): State<Shared>, Extension(role): Extension<Role>, headers: HeaderMap, Query(q): Query<Q>, UrlPath(id): UrlPath<String>) -> R<Schedule> {
    Ok(Json(c.schedules.resume(&id, &caller(role, &headers, &q))?))
}

async fn run_now(State(c): State<Shared>, Extension(role): Extension<Role>, headers: HeaderMap, Query(q): Query<Q>, UrlPath(id): UrlPath<String>) -> R<serde_json::Value> {
    let job = c.schedules.run_now(&id, &caller(role, &headers, &q), &*c)?;
    Ok(Json(json!({ "job_id": job })))
}

async fn runs(State(c): State<Shared>, UrlPath(id): UrlPath<String>, Query(q): Query<Q>) -> R<Vec<ScheduleRun>> {
    c.schedules.get(&id)?;
    Ok(Json(c.schedules.runs(&id, q.limit.unwrap_or(50).min(500))?))
}

#[cfg(test)]
mod tests {
    use std::cell::RefCell;
    use std::collections::HashSet;

    use chrono::DateTime;
    use mito_proto::{Battery, DeviceInfo, Resources};

    use super::*;

    const MIN: i64 = 60_000;
    const HOUR: i64 = 60 * MIN;

    fn utc(s: &str) -> i64 {
        DateTime::parse_from_rfc3339(s).unwrap().timestamp_millis()
    }

    fn owner(name: &str) -> Caller {
        Caller { admin: false, owner: format!("client:{name}") }
    }

    fn admin() -> Caller {
        Caller { admin: true, owner: "admin:root".into() }
    }

    fn new(kind: ScheduleKind, expr: &str) -> NewSchedule {
        NewSchedule {
            name: None,
            spec: JobSpec::shell("echo hi"),
            kind,
            expr: expr.into(),
            timezone: Some("UTC".into()),
            jitter_secs: None,
            if_unavailable: None,
            wait_limit_secs: None,
            if_still_running: None,
            conditions: Conditions::default(),
            expires_ms: None,
            created_via: None,
            parent_job_id: None,
        }
    }

    #[derive(Default)]
    struct FakeHost {
        devices: RefCell<Vec<DeviceView>>,
        submitted: RefCell<Vec<JobSpec>>,
        running: RefCell<HashSet<String>>,
    }

    impl Host for FakeHost {
        fn devices(&self) -> Vec<DeviceView> {
            self.devices.borrow().clone()
        }
        fn submit(&self, spec: JobSpec) -> Result<String> {
            let mut v = self.submitted.borrow_mut();
            v.push(spec);
            let id = format!("job{}", v.len());
            self.running.borrow_mut().insert(id.clone());
            Ok(id)
        }
        fn job_active(&self, id: &str) -> bool {
            self.running.borrow().contains(id)
        }
    }

    fn device(name: &str, online: bool, battery: Option<(f32, bool)>) -> DeviceView {
        let info: DeviceInfo = serde_json::from_value(json!({
            "device_id": format!("id-{name}"), "name": name, "platform": "linux", "arch": "x86_64",
            "os_version": "t", "hostname": name, "worker_version": "0", "backends": [], "agents": [],
            "max_concurrent_jobs": 4, "reserve_mb": 0
        }))
        .unwrap_or_else(|e| panic!("device info shape changed: {e}"));
        DeviceView {
            info,
            resources: Resources { accepting: true, battery: battery.map(|(percent, charging)| Battery { percent, charging }), ..Default::default() },
            online,
            draining: false,
            last_seen_ms: 0,
            connected_ms: None,
            running_jobs: vec![],
            reserved_mb: 0,
            schedulable_mb: 0,
            schedulable_disk_mb: None,
        }
    }

    fn store(clock: &Arc<ManualClock>) -> Schedules {
        Schedules::open_with_clock(None, clock.clone()).unwrap()
    }

    fn sched(s: &Schedules, n: NewSchedule) -> Schedule {
        s.create(n, &owner("a")).unwrap()
    }

    // ----- pure policy ---------------------------------------------------------

    fn base() -> Schedule {
        let c = ManualClock::new(0);
        let s = store(&c);
        s.create(new(ScheduleKind::Every, "1h"), &owner("a")).unwrap()
    }

    fn facts(now: i64) -> Facts {
        Facts { now, target: Ok(()), previous_running: false, has_pending: false }
    }

    #[test]
    fn unavailable_policies() {
        let mut s = base();
        let f = Facts { target: Err("waiting for pixel to come online".into()), ..facts(1000) };
        s.if_unavailable = IfUnavailable::Skip;
        assert!(matches!(decide_fire(&s, 1000, &f), Decision::Skip(_)));
        s.if_unavailable = IfUnavailable::Wait;
        assert!(matches!(decide_fire(&s, 1000, &f), Decision::Defer(_)));
        s.if_unavailable = IfUnavailable::CatchUp;
        assert!(matches!(decide_fire(&s, 1000, &f), Decision::Defer(_)));
        assert_eq!(decide_fire(&s, 1000, &facts(1000)), Decision::Start);
    }

    #[test]
    fn overlap_policies() {
        let mut s = base();
        let f = Facts { previous_running: true, ..facts(1000) };
        s.if_still_running = IfStillRunning::Skip;
        assert!(matches!(decide_fire(&s, 1000, &f), Decision::Skip(_)));
        s.if_still_running = IfStillRunning::Queue;
        assert!(matches!(decide_fire(&s, 1000, &f), Decision::Defer(_)));
        // At most one waiting: a second fire while one is held is skipped.
        let held = Facts { has_pending: true, ..f.clone() };
        assert!(matches!(decide_fire(&s, 1000, &held), Decision::Skip(_)));
        s.if_still_running = IfStillRunning::Allow;
        assert_eq!(decide_fire(&s, 1000, &f), Decision::Start);
    }

    #[test]
    fn pending_waits_then_starts_or_gives_up() {
        let mut s = base();
        s.wait_limit_secs = 3600;
        s.if_unavailable = IfUnavailable::Wait;
        let down = |now| Facts { target: Err("offline".into()), ..facts(now) };
        assert!(matches!(decide_pending(&s, 0, &down(30 * MIN)), Decision::Defer(_)));
        assert_eq!(decide_pending(&s, 0, &facts(30 * MIN)), Decision::Start);
        assert!(matches!(decide_pending(&s, 0, &down(61 * MIN)), Decision::Missed(_)));
        // catch_up has no limit.
        s.if_unavailable = IfUnavailable::CatchUp;
        assert!(matches!(decide_pending(&s, 0, &down(48 * HOUR)), Decision::Defer(_)));
        assert_eq!(decide_pending(&s, 0, &facts(48 * HOUR)), Decision::Start);
        // A queued run waits for the previous one.
        s.if_still_running = IfStillRunning::Queue;
        assert!(matches!(decide_pending(&s, 0, &Facts { previous_running: true, ..facts(MIN) }), Decision::Defer(_)));
    }

    #[test]
    fn late_fires_follow_the_policy_and_never_backlog() {
        let mut s = base();
        let f = facts(10 * HOUR);
        let due = 0;
        s.if_unavailable = IfUnavailable::Skip;
        assert!(matches!(decide_fire(&s, due, &f), Decision::Missed(_)));
        s.if_unavailable = IfUnavailable::Wait;
        s.wait_limit_secs = 3600;
        assert!(matches!(decide_fire(&s, due, &f), Decision::Missed(_)));
        assert_eq!(decide_fire(&s, 10 * HOUR - 10 * MIN, &f), Decision::Start);
        s.if_unavailable = IfUnavailable::CatchUp;
        assert_eq!(decide_fire(&s, due, &f), Decision::Start);
        // A fire only seconds late is a normal fire for every policy.
        s.if_unavailable = IfUnavailable::Skip;
        assert_eq!(decide_fire(&s, 10 * HOUR - 5_000, &f), Decision::Start);
    }

    #[test]
    fn target_status_checks_device_and_conditions() {
        let place = |d: &str| Placement { device: Some(d.into()), ..Default::default() };
        let none = Conditions::default();
        let devs = vec![device("pixel", true, Some((50.0, false))), device("desk", false, None)];
        assert!(target_status(&Placement::default(), &none, &[]).is_ok());
        assert!(target_status(&place("pixel"), &none, &devs).is_ok());
        assert!(target_status(&place("desk"), &none, &devs).unwrap_err().contains("online"));
        assert!(target_status(&place("ghost"), &none, &devs).unwrap_err().contains("appear"));
        let charging = Conditions { only_when_charging: true, min_battery: None };
        assert!(target_status(&place("pixel"), &charging, &devs).unwrap_err().contains("charge"));
        let plugged = vec![device("pixel", true, Some((50.0, true)))];
        assert!(target_status(&place("pixel"), &charging, &plugged).is_ok());
        let min = Conditions { only_when_charging: false, min_battery: Some(60.0) };
        assert!(target_status(&place("pixel"), &min, &devs).unwrap_err().contains("60%"));
        // A mains-powered device has no battery to check.
        let mains = vec![device("desk", true, None)];
        assert!(target_status(&place("desk"), &charging, &mains).is_ok());
    }

    // ----- guard rails ---------------------------------------------------------

    #[test]
    fn cap_applies_to_everyone() {
        let c = ManualClock::new(0);
        let s = store(&c);
        for _ in 0..MAX_ACTIVE_PER_OWNER {
            s.create(new(ScheduleKind::Every, "1h"), &owner("a")).unwrap();
        }
        assert!(matches!(s.create(new(ScheduleKind::Every, "1h"), &owner("a")), Err(SchedErr::Limit(_))));
        // Another owner is unaffected; pausing frees a slot.
        s.create(new(ScheduleKind::Every, "1h"), &owner("b")).unwrap();
        let first = s.list().unwrap().into_iter().find(|x| x.owner == "client:a").unwrap();
        s.pause(&first.id, &owner("a")).unwrap();
        s.create(new(ScheduleKind::Every, "1h"), &owner("a")).unwrap();
    }

    #[test]
    fn mcp_minimum_interval_and_expiry() {
        let c = ManualClock::new(utc("2026-12-16T00:00:00Z"));
        let s = store(&c);
        let mcp = |kind, expr: &str| NewSchedule { created_via: Some("mcp".into()), ..new(kind, expr) };
        assert!(matches!(s.create(mcp(ScheduleKind::Every, "1m"), &owner("a")), Err(SchedErr::Limit(_))));
        assert!(matches!(s.create(mcp(ScheduleKind::Cron, "*/2 * * * *"), &owner("a")), Err(SchedErr::Limit(_))));
        let ok = s.create(mcp(ScheduleKind::Every, "5m"), &owner("a")).unwrap();
        assert_eq!(ok.expires_ms, Some(c.now_ms() + MCP_EXPIRY_MS));
        // A longer expiry asked for is clamped to 30 days.
        let far = NewSchedule { expires_ms: Some(c.now_ms() + 365 * 24 * HOUR), ..mcp(ScheduleKind::Every, "1h") };
        assert_eq!(s.create(far, &owner("a")).unwrap().expires_ms, Some(c.now_ms() + MCP_EXPIRY_MS));
        // One-shots need no expiry and may be soon.
        let at = s.create(mcp(ScheduleKind::At, "2026-12-16T00:01:00Z"), &owner("a")).unwrap();
        assert_eq!(at.expires_ms, None);
        // The same short interval is fine for a person.
        s.create(new(ScheduleKind::Every, "10s"), &owner("a")).unwrap();
    }

    #[test]
    fn depth_follows_the_parent_job_chain() {
        let c = ManualClock::new(utc("2026-12-16T00:00:00Z"));
        let s = store(&c);
        let host = FakeHost::default();
        let mcp = |parent: Option<String>| NewSchedule {
            created_via: Some("mcp".into()),
            parent_job_id: parent,
            ..new(ScheduleKind::At, "2026-12-16T01:00:00Z")
        };
        // An agent started by a person (parent job not from a schedule) is depth 1.
        let s1 = s.create(mcp(Some("manual-job".into())), &owner("a")).unwrap();
        assert_eq!(s1.depth, 1);
        let mut parent = s1;
        for expect in 2..=MAX_DEPTH {
            let job = s.run_now(&parent.id, &owner("a"), &host).unwrap();
            parent = s.create(mcp(Some(job)), &owner("a")).unwrap();
            assert_eq!(parent.depth, expect);
        }
        let job = s.run_now(&parent.id, &owner("a"), &host).unwrap();
        assert!(matches!(s.create(mcp(Some(job)), &owner("a")), Err(SchedErr::Limit(_))));
        // Deleting the parent does not reset the chain.
        s.delete(&parent.id, &owner("a")).unwrap();
        let job2 = host.submitted.borrow().len();
        assert!(job2 >= 3);
    }

    #[test]
    fn agent_jobs_get_a_default_timeout() {
        let c = ManualClock::new(0);
        let s = store(&c);
        let mut n = new(ScheduleKind::Every, "1h");
        n.spec = JobSpec::new(JobKind::Agent { agent: "claude".into(), prompt: "x".into(), args: vec![] });
        assert_eq!(s.create(n.clone(), &owner("a")).unwrap().spec.limits.timeout_secs, Some(AGENT_DEFAULT_TIMEOUT_SECS));
        n.spec.limits.timeout_secs = Some(60);
        assert_eq!(s.create(n, &owner("a")).unwrap().spec.limits.timeout_secs, Some(60));
        assert_eq!(s.create(new(ScheduleKind::Every, "1h"), &owner("a")).unwrap().spec.limits.timeout_secs, None);
    }

    #[test]
    fn permissions_owner_or_admin() {
        let c = ManualClock::new(0);
        let s = store(&c);
        let mine = sched(&s, new(ScheduleKind::Every, "1h"));
        assert!(matches!(s.pause(&mine.id, &owner("b")), Err(SchedErr::Forbidden(_))));
        assert!(matches!(s.delete(&mine.id, &owner("b")), Err(SchedErr::Forbidden(_))));
        // Everyone can read.
        assert_eq!(s.get(&mine.id).unwrap().id, mine.id);
        s.pause(&mine.id, &admin()).unwrap();
        s.delete(&mine.id, &owner("a")).unwrap();
        assert!(matches!(s.get(&mine.id), Err(SchedErr::NotFound)));
    }

    #[test]
    fn rejects_bad_timing() {
        let c = ManualClock::new(utc("2026-12-16T00:00:00Z"));
        let s = store(&c);
        for (k, e) in [(ScheduleKind::Cron, "nope"), (ScheduleKind::Every, "0s"), (ScheduleKind::At, "2020-01-01T00:00:00Z"), (ScheduleKind::At, "soon")] {
            assert!(s.create(new(k, e), &owner("a")).is_err(), "{e}");
        }
        let mut n = new(ScheduleKind::Cron, "0 2 * * *");
        n.timezone = Some("Mars/Base".into());
        assert!(s.create(n, &owner("a")).is_err());
    }

    // ----- the timer -----------------------------------------------------------

    #[test]
    fn every_fires_on_its_slots_and_tags_the_job() {
        let t0 = utc("2026-12-16T00:00:00Z");
        let c = ManualClock::new(t0);
        let s = store(&c);
        let host = FakeHost::default();
        let sc = sched(&s, NewSchedule { if_still_running: Some(IfStillRunning::Allow), ..new(ScheduleKind::Every, "1h") });
        s.tick(&host);
        assert!(host.submitted.borrow().is_empty());
        c.set(t0 + HOUR + 500);
        s.tick(&host);
        s.tick(&host); // idempotent within the slot
        assert_eq!(host.submitted.borrow().len(), 1);
        assert_eq!(host.submitted.borrow()[0].env.get(SCHEDULE_ENV), Some(&sc.id));
        c.set(t0 + 2 * HOUR + 500);
        s.tick(&host);
        let after = s.get(&sc.id).unwrap();
        assert_eq!(after.run_count, 2);
        assert_eq!(after.next_fire_ms, Some(t0 + 3 * HOUR));
        let runs = s.runs(&sc.id, 10).unwrap();
        assert_eq!(runs.len(), 2);
        assert!(runs.iter().all(|r| r.outcome == RunOutcome::Started && r.job_id.is_some()));
    }

    #[test]
    fn at_runs_once_then_is_done() {
        let t0 = utc("2026-12-16T00:00:00Z");
        let c = ManualClock::new(t0);
        let s = store(&c);
        let host = FakeHost::default();
        let sc = sched(&s, new(ScheduleKind::At, "2026-12-16T00:10:00Z"));
        c.set(t0 + 10 * MIN);
        s.tick(&host);
        s.tick(&host);
        assert_eq!(host.submitted.borrow().len(), 1);
        assert_eq!(s.get(&sc.id).unwrap().state, ScheduleState::Done);
    }

    #[test]
    fn overlap_skip_and_queue_with_a_long_job() {
        let t0 = utc("2026-12-16T00:00:00Z");
        let c = ManualClock::new(t0);
        let s = store(&c);
        let host = FakeHost::default();
        let skip = sched(&s, new(ScheduleKind::Every, "10m"));
        let queue = sched(&s, NewSchedule { if_still_running: Some(IfStillRunning::Queue), ..new(ScheduleKind::Every, "10m") });
        c.set(t0 + 10 * MIN + 1000);
        s.tick(&host); // both start
        assert_eq!(host.submitted.borrow().len(), 2);
        c.set(t0 + 20 * MIN + 1000);
        s.tick(&host); // jobs still running
        assert_eq!(host.submitted.borrow().len(), 2);
        let sk = s.runs(&skip.id, 10).unwrap();
        assert_eq!(sk[0].outcome, RunOutcome::Skipped);
        assert!(s.get(&queue.id).unwrap().pending_since_ms.is_some());
        // Previous runs finish: the queued one starts, the skipped one waits for its next slot.
        host.running.borrow_mut().clear();
        c.set(t0 + 21 * MIN);
        s.tick(&host);
        assert_eq!(host.submitted.borrow().len(), 3);
        assert!(s.get(&queue.id).unwrap().pending_since_ms.is_none());
    }

    #[test]
    fn wait_then_start_when_device_returns_or_miss_after_limit() {
        let t0 = utc("2026-12-16T00:00:00Z");
        let c = ManualClock::new(t0);
        let s = store(&c);
        let host = FakeHost::default();
        host.devices.borrow_mut().push(device("pixel", false, None));
        let mut n = new(ScheduleKind::Every, "6h");
        n.spec.placement.device = Some("pixel".into());
        n.wait_limit_secs = Some(3600);
        let back = s.create(n.clone(), &owner("a")).unwrap();
        let gone = s.create(n, &owner("a")).unwrap();
        c.set(t0 + 6 * HOUR);
        s.tick(&host);
        assert!(host.submitted.borrow().is_empty());
        assert!(s.get(&back.id).unwrap().pending_reason.unwrap().contains("online"));
        // Back within the limit: both start.
        c.set(t0 + 6 * HOUR + 30 * MIN);
        host.devices.borrow_mut()[0] = device("pixel", true, None);
        s.tick(&host);
        assert_eq!(host.submitted.borrow().len(), 2);
        let _ = gone;
        // Another round where the device stays away past the limit.
        host.devices.borrow_mut()[0] = device("pixel", false, None);
        host.running.borrow_mut().clear();
        c.set(t0 + 12 * HOUR);
        s.tick(&host);
        c.set(t0 + 12 * HOUR + 2 * HOUR);
        s.tick(&host);
        assert_eq!(host.submitted.borrow().len(), 2);
        let runs = s.runs(&back.id, 10).unwrap();
        assert_eq!(runs[0].outcome, RunOutcome::Missed);
    }

    #[test]
    fn skip_records_a_skipped_run_and_moves_on() {
        let t0 = utc("2026-12-16T00:00:00Z");
        let c = ManualClock::new(t0);
        let s = store(&c);
        let host = FakeHost::default();
        let mut n = new(ScheduleKind::Every, "5m");
        n.spec.placement.device = Some("pixel".into());
        n.if_unavailable = Some(IfUnavailable::Skip);
        let sc = s.create(n, &owner("a")).unwrap();
        c.set(t0 + 5 * MIN + 100);
        s.tick(&host);
        let r = s.runs(&sc.id, 5).unwrap();
        assert_eq!(r[0].outcome, RunOutcome::Skipped);
        assert_eq!(s.get(&sc.id).unwrap().next_fire_ms, Some(t0 + 10 * MIN));
    }

    #[test]
    fn conditions_hold_a_run_until_charging() {
        let t0 = utc("2026-12-16T00:00:00Z");
        let c = ManualClock::new(t0);
        let s = store(&c);
        let host = FakeHost::default();
        host.devices.borrow_mut().push(device("pixel", true, Some((80.0, false))));
        let mut n = new(ScheduleKind::At, "2026-12-16T01:00:00Z");
        n.spec.placement.device = Some("pixel".into());
        n.conditions.only_when_charging = true;
        let sc = s.create(n, &owner("a")).unwrap();
        c.set(t0 + HOUR);
        s.tick(&host);
        assert!(host.submitted.borrow().is_empty());
        // One-shot stays active (held) until it resolves.
        assert_eq!(s.get(&sc.id).unwrap().state, ScheduleState::Active);
        host.devices.borrow_mut()[0] = device("pixel", true, Some((80.0, true)));
        c.set(t0 + HOUR + 5 * MIN);
        s.tick(&host);
        assert_eq!(host.submitted.borrow().len(), 1);
        assert_eq!(s.get(&sc.id).unwrap().state, ScheduleState::Done);
    }

    #[test]
    fn jitter_stays_within_bounds_and_is_stable() {
        let t0 = utc("2026-12-16T00:00:00Z");
        let c = ManualClock::new(t0);
        let s = store(&c);
        let sc = sched(&s, NewSchedule { jitter_secs: Some(120), ..new(ScheduleKind::Every, "1h") });
        let next = sc.next_fire_ms.unwrap();
        assert!(next >= t0 + HOUR && next <= t0 + HOUR + 120_000);
        assert_eq!(compute_next(&sc, t0).unwrap(), Some(next));
    }

    #[test]
    fn expired_schedules_stop_and_can_be_renewed() {
        let t0 = utc("2026-12-16T00:00:00Z");
        let c = ManualClock::new(t0);
        let s = store(&c);
        let host = FakeHost::default();
        let sc = s.create(NewSchedule { created_via: Some("mcp".into()), if_still_running: Some(IfStillRunning::Allow), ..new(ScheduleKind::Every, "1h") }, &owner("a")).unwrap();
        c.set(t0 + MCP_EXPIRY_MS + HOUR);
        s.tick(&host);
        assert!(host.submitted.borrow().is_empty());
        assert_eq!(s.get(&sc.id).unwrap().state, ScheduleState::Expired);
        let renewed = s.resume(&sc.id, &owner("a")).unwrap();
        assert_eq!(renewed.state, ScheduleState::Active);
        assert_eq!(renewed.expires_ms, Some(c.now_ms() + MCP_EXPIRY_MS));
    }

    #[test]
    fn pause_and_resume_do_not_replay_missed_fires() {
        let t0 = utc("2026-12-16T00:00:00Z");
        let c = ManualClock::new(t0);
        let s = store(&c);
        let host = FakeHost::default();
        let sc = sched(&s, new(ScheduleKind::Every, "1h"));
        s.pause(&sc.id, &owner("a")).unwrap();
        c.set(t0 + 10 * HOUR + 1000);
        s.tick(&host);
        assert!(host.submitted.borrow().is_empty());
        let r = s.resume(&sc.id, &owner("a")).unwrap();
        assert_eq!(r.next_fire_ms, Some(t0 + 11 * HOUR));
    }

    #[test]
    fn run_now_does_not_move_the_schedule() {
        let t0 = utc("2026-12-16T00:00:00Z");
        let c = ManualClock::new(t0);
        let s = store(&c);
        let host = FakeHost::default();
        let sc = sched(&s, new(ScheduleKind::Every, "1h"));
        s.run_now(&sc.id, &owner("a"), &host).unwrap();
        assert_eq!(host.submitted.borrow().len(), 1);
        assert_eq!(s.get(&sc.id).unwrap().next_fire_ms, sc.next_fire_ms);
    }

    // ----- restart -------------------------------------------------------------

    fn temp_db(tag: &str) -> std::path::PathBuf {
        let p = std::env::temp_dir().join(format!("mito-sched-{tag}-{}.db", new_id()));
        let _ = std::fs::remove_file(&p);
        p
    }

    fn reopen(path: &Path, c: &Arc<ManualClock>) -> Schedules {
        Schedules::open_with_clock(Some(path), c.clone()).unwrap()
    }

    #[test]
    fn restart_keeps_schedules_and_applies_each_policy_without_backlog() {
        let path = temp_db("restart");
        let t0 = utc("2026-12-16T00:00:00Z");
        let c = ManualClock::new(t0);
        let ids: Vec<(IfUnavailable, String)> = {
            let s = reopen(&path, &c);
            [IfUnavailable::Skip, IfUnavailable::Wait, IfUnavailable::CatchUp]
                .into_iter()
                .map(|p| (p, s.create(NewSchedule { if_unavailable: Some(p), wait_limit_secs: Some(3600), ..new(ScheduleKind::Every, "1h") }, &owner("a")).unwrap().id))
                .collect()
        };
        // Coordinator "down" for ten hours, then restarts.
        c.set(t0 + 10 * HOUR + 5 * MIN);
        let s = reopen(&path, &c);
        assert_eq!(s.list().unwrap().len(), 3);
        let host = FakeHost::default();
        s.tick(&host);
        s.tick(&host);
        for (p, id) in &ids {
            let sc = s.get(id).unwrap();
            let runs = s.runs(id, 10).unwrap();
            // Exactly one decision for the whole outage, and the next fire is in the future.
            assert_eq!(runs.len(), 1, "{p:?}");
            assert_eq!(sc.next_fire_ms, Some(t0 + 11 * HOUR));
            let expect = if *p == IfUnavailable::CatchUp { RunOutcome::Started } else { RunOutcome::Missed };
            assert_eq!(runs[0].outcome, expect, "{p:?}");
        }
        assert_eq!(host.submitted.borrow().len(), 1);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn restart_recent_fire_within_wait_limit_still_runs() {
        let path = temp_db("recent");
        let t0 = utc("2026-12-16T00:00:00Z");
        let c = ManualClock::new(t0);
        let id = reopen(&path, &c).create(new(ScheduleKind::Every, "1h"), &owner("a")).unwrap().id;
        // Down across the fire time for 5 minutes (default policy: wait, limit 1h).
        c.set(t0 + HOUR + 5 * MIN);
        let s = reopen(&path, &c);
        let host = FakeHost::default();
        s.tick(&host);
        assert_eq!(host.submitted.borrow().len(), 1);
        assert_eq!(s.get(&id).unwrap().next_fire_ms, Some(t0 + 2 * HOUR));
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn held_runs_survive_a_restart() {
        let path = temp_db("held");
        let t0 = utc("2026-12-16T00:00:00Z");
        let c = ManualClock::new(t0);
        let host = FakeHost::default();
        let mut n = new(ScheduleKind::At, "2026-12-16T01:00:00Z");
        n.spec.placement.device = Some("pixel".into());
        let id = {
            let s = reopen(&path, &c);
            let id = s.create(n, &owner("a")).unwrap().id;
            c.set(t0 + HOUR);
            s.tick(&host);
            assert!(s.get(&id).unwrap().pending_since_ms.is_some());
            id
        };
        let s = reopen(&path, &c);
        host.devices.borrow_mut().push(device("pixel", true, None));
        c.set(t0 + HOUR + 10 * MIN);
        s.tick(&host);
        assert_eq!(host.submitted.borrow().len(), 1);
        assert_eq!(s.get(&id).unwrap().state, ScheduleState::Done);
        let _ = std::fs::remove_file(&path);
    }
}
