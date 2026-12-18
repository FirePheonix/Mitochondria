//! Scheduled jobs: a saved [`JobSpec`] plus a timing rule. See `docs/scheduling.md`.

use serde::{Deserialize, Serialize};

use crate::JobSpec;

/// The three timing forms. The stored value is always one of these plus `expr`.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ScheduleKind {
    /// Five-field cron expression in the schedule's timezone.
    Cron,
    /// A plain interval ("30m", "6h"), counted from the schedule's start.
    Every,
    /// One timestamp (RFC 3339, or local time in the schedule's timezone).
    At,
}

/// What to do when the target device is unavailable at fire time (or the
/// coordinator was down).
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum IfUnavailable {
    Skip,
    #[default]
    Wait,
    CatchUp,
}

/// What to do when the previous run is still going.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum IfStillRunning {
    #[default]
    Skip,
    Queue,
    Allow,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ScheduleState {
    Active,
    Paused,
    /// A one-shot that has run.
    Done,
    /// A repeating schedule past its `expires_ms`; renew it to continue.
    Expired,
}

/// Checked at fire time against the target device.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
pub struct Conditions {
    #[serde(default)]
    pub only_when_charging: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub min_battery: Option<f32>,
}

impl Conditions {
    pub fn is_empty(&self) -> bool {
        !self.only_when_charging && self.min_battery.is_none()
    }
}

/// A stored schedule.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Schedule {
    pub id: String,
    pub name: String,
    /// Who made it: `<role>:<token fingerprint>` for now (swap for a token id later).
    pub owner: String,
    /// `cli`, `api`, `mcp`, `app`…; `mcp` triggers the agent guard rails.
    pub created_via: String,
    pub created_ms: i64,
    pub updated_ms: i64,
    pub spec: JobSpec,
    pub kind: ScheduleKind,
    pub expr: String,
    /// IANA zone name.
    pub timezone: String,
    #[serde(default)]
    pub jitter_secs: u64,
    #[serde(default)]
    pub if_unavailable: IfUnavailable,
    pub wait_limit_secs: u64,
    #[serde(default)]
    pub if_still_running: IfStillRunning,
    #[serde(default)]
    pub conditions: Conditions,
    pub state: ScheduleState,
    /// When it fires next (including jitter); `None` for paused/done/expired.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub next_fire_ms: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_fire_ms: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expires_ms: Option<i64>,
    /// 0 for people; 1+ for schedules made by agents (parent's depth + 1).
    #[serde(default)]
    pub depth: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parent_job_id: Option<String>,
    #[serde(default)]
    pub run_count: u64,
    /// A fire is held back (device unavailable or previous run still going):
    /// when it was due.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pending_since_ms: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pending_reason: Option<String>,
}

/// Body of `POST /api/schedules`.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct NewSchedule {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    pub spec: JobSpec,
    pub kind: ScheduleKind,
    pub expr: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub timezone: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub jitter_secs: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub if_unavailable: Option<IfUnavailable>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub wait_limit_secs: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub if_still_running: Option<IfStillRunning>,
    #[serde(default)]
    pub conditions: Conditions,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expires_ms: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_via: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parent_job_id: Option<String>,
}

/// Body of `PATCH /api/schedules/{id}`; every field optional.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
pub struct SchedulePatch {
    pub name: Option<String>,
    pub kind: Option<ScheduleKind>,
    pub expr: Option<String>,
    pub timezone: Option<String>,
    pub jitter_secs: Option<u64>,
    pub if_unavailable: Option<IfUnavailable>,
    pub wait_limit_secs: Option<u64>,
    pub if_still_running: Option<IfStillRunning>,
    pub conditions: Option<Conditions>,
    pub expires_ms: Option<i64>,
}

/// How one fire turned out.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum RunOutcome {
    Started,
    Skipped,
    /// Not run at all because the coordinator was down or the wait limit passed.
    Missed,
}

impl RunOutcome {
    pub fn as_str(self) -> &'static str {
        match self {
            RunOutcome::Started => "started",
            RunOutcome::Skipped => "skipped",
            RunOutcome::Missed => "missed",
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct ScheduleRun {
    pub schedule_id: String,
    pub fired_ms: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub job_id: Option<String>,
    pub outcome: RunOutcome,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

/// Env key set on every job a schedule starts.
pub const SCHEDULE_ENV: &str = "MITO_SCHEDULE_ID";

/// Guard rails for schedules agents create (over MCP).
pub const MAX_ACTIVE_PER_OWNER: usize = 20;
pub const MCP_MIN_INTERVAL_SECS: u64 = 300;
pub const MCP_EXPIRY_MS: i64 = 30 * 24 * 3600 * 1000;
pub const MAX_DEPTH: u32 = 3;
/// Default `limits.timeout_secs` for scheduled agent jobs.
pub const AGENT_DEFAULT_TIMEOUT_SECS: u64 = 1800;
