//! Job statistics over a time window, computed from the coordinator's job list.

use std::collections::{BTreeMap, HashMap};

use serde::Serialize;
use mito_proto::{Job, JobKind, JobState};

/// Most jobs examined per request, so a huge history stays cheap.
pub const MAX_JOBS: usize = 20_000;

#[derive(Serialize, Debug, Default, PartialEq, Clone)]
pub struct Pct {
    pub count: usize,
    pub p50_ms: Option<i64>,
    pub p95_ms: Option<i64>,
}

#[derive(Serialize, Debug, Default, PartialEq, Clone)]
pub struct Group {
    pub name: String,
    pub total: usize,
    pub succeeded: usize,
    pub failed: usize,
    pub success_rate: Option<f64>,
    pub duration: Pct,
    pub queue_wait: Pct,
}

#[derive(Serialize, Debug, PartialEq, Clone)]
pub struct Failure {
    pub reason: String,
    pub count: usize,
}

#[derive(Serialize, Debug, Default, PartialEq, Clone)]
pub struct Stats {
    pub window_secs: i64,
    pub total: usize,
    pub by_state: BTreeMap<String, usize>,
    /// succeeded / (succeeded + failed + timed out + memory exceeded);
    /// cancelled jobs are not counted either way. `None` when nothing finished.
    pub success_rate: Option<f64>,
    pub duration: Pct,
    pub queue_wait: Pct,
    pub by_device: Vec<Group>,
    pub by_kind: Vec<Group>,
    pub top_failures: Vec<Failure>,
}

/// Nearest-rank percentile of an already sorted slice.
pub fn percentile(sorted: &[i64], p: f64) -> Option<i64> {
    if sorted.is_empty() {
        return None;
    }
    let rank = ((p / 100.0) * sorted.len() as f64).ceil().max(1.0) as usize;
    Some(sorted[rank.min(sorted.len()) - 1])
}

fn pct(mut v: Vec<i64>) -> Pct {
    v.sort_unstable();
    Pct { count: v.len(), p50_ms: percentile(&v, 50.0), p95_ms: percentile(&v, 95.0) }
}

pub fn kind_label(k: &JobKind) -> String {
    match k {
        JobKind::Shell { .. } => "shell".into(),
        JobKind::Command { .. } => "command".into(),
        JobKind::Agent { agent, .. } => format!("agent:{agent}"),
    }
}

fn is_failure(s: JobState) -> bool {
    matches!(s, JobState::Failed | JobState::TimedOut | JobState::MemoryExceeded)
}

/// A short, stable reason for grouping failures.
pub fn failure_reason(j: &Job) -> String {
    let base = match (&j.error, j.exit_code) {
        (Some(e), _) if !e.trim().is_empty() => e.lines().next().unwrap_or("").trim().to_string(),
        (_, Some(c)) => format!("exit code {c}"),
        _ => j.state.as_str().to_string(),
    };
    let mut r: String = base.chars().take(120).collect();
    if r.is_empty() {
        r = j.state.as_str().to_string();
    }
    r
}

#[derive(Default)]
struct Acc {
    total: usize,
    succeeded: usize,
    failed: usize,
    durations: Vec<i64>,
    waits: Vec<i64>,
}

impl Acc {
    fn add(&mut self, j: &Job) {
        self.total += 1;
        if j.state == JobState::Succeeded {
            self.succeeded += 1;
        } else if is_failure(j.state) {
            self.failed += 1;
        }
        if let (Some(s), Some(f)) = (j.started_ms, j.finished_ms)
            && j.state.is_terminal()
            && f >= s
        {
            self.durations.push(f - s);
        }
        if let Some(s) = j.started_ms {
            self.waits.push((s - j.created_ms).max(0));
        }
    }

    fn group(self, name: String) -> Group {
        let done = self.succeeded + self.failed;
        Group {
            name,
            total: self.total,
            succeeded: self.succeeded,
            failed: self.failed,
            success_rate: (done > 0).then_some(self.succeeded as f64 / done as f64),
            duration: pct(self.durations),
            queue_wait: pct(self.waits),
        }
    }
}

fn groups(m: HashMap<String, Acc>) -> Vec<Group> {
    let mut v: Vec<Group> = m.into_iter().map(|(k, a)| a.group(k)).collect();
    v.sort_by(|a, b| b.total.cmp(&a.total).then(a.name.cmp(&b.name)));
    v
}

/// `device_names` maps device id to a display name.
pub fn compute(jobs: &[Job], now_ms: i64, window_ms: i64, device_names: &HashMap<String, String>) -> Stats {
    let cutoff = now_ms - window_ms;
    let mut st = Stats { window_secs: window_ms / 1000, ..Default::default() };
    let mut all = Acc::default();
    let mut devs: HashMap<String, Acc> = HashMap::new();
    let mut kinds: HashMap<String, Acc> = HashMap::new();
    let mut reasons: HashMap<String, usize> = HashMap::new();

    for j in jobs.iter().filter(|j| j.created_ms >= cutoff) {
        st.total += 1;
        *st.by_state.entry(j.state.as_str().to_string()).or_default() += 1;
        all.add(j);
        kinds.entry(kind_label(&j.spec.kind)).or_default().add(j);
        if let Some(d) = &j.device_id {
            let name = device_names.get(d).cloned().unwrap_or_else(|| d.clone());
            devs.entry(name).or_default().add(j);
        }
        if is_failure(j.state) {
            *reasons.entry(failure_reason(j)).or_default() += 1;
        }
    }

    let g = all.group(String::new());
    st.success_rate = g.success_rate;
    st.duration = g.duration;
    st.queue_wait = g.queue_wait;
    st.by_device = groups(devs);
    st.by_kind = groups(kinds);
    let mut f: Vec<Failure> = reasons.into_iter().map(|(reason, count)| Failure { reason, count }).collect();
    f.sort_by(|a, b| b.count.cmp(&a.count).then(a.reason.cmp(&b.reason)));
    f.truncate(10);
    st.top_failures = f;
    st
}

/// `1h`, `24h`, `7d`, `30m`, `90s` into milliseconds.
pub fn parse_window(s: &str) -> Option<i64> {
    let s = s.trim();
    let (num, unit) = s.split_at(s.find(|c: char| !c.is_ascii_digit())?);
    let n: i64 = num.parse().ok()?;
    let mult = match unit {
        "s" => 1_000,
        "m" => 60_000,
        "h" => 3_600_000,
        "d" => 86_400_000,
        _ => return None,
    };
    (n > 0).then(|| n.checked_mul(mult)).flatten()
}

#[cfg(test)]
mod tests {
    use super::*;
    use mito_proto::JobSpec;

    fn job(id: &str, state: JobState, created: i64, started: Option<i64>, finished: Option<i64>) -> Job {
        Job {
            id: id.into(),
            spec: JobSpec {
                name: None,
                kind: JobKind::Shell { script: "x".into() },
                env: Default::default(),
                unset_env: vec![],
                workspace: Default::default(),
                resources: Default::default(),
                limits: Default::default(),
                placement: Default::default(),
                backend: Default::default(),
                image: None,
                max_retries: 2,
                group: None,
                parent: None,
                pty: None,
                continues: None,
                resume_session: None,
                restart_on_fail: 0,
                private: false,
            },
            state,
            device_id: Some("d1".into()),
            attempt: 1,
            created_ms: created,
            started_ms: started,
            finished_ms: finished,
            exit_code: None,
            error: None,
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
    fn percentiles() {
        assert_eq!(percentile(&[], 50.0), None);
        let v: Vec<i64> = (1..=100).collect();
        assert_eq!(percentile(&v, 50.0), Some(50));
        assert_eq!(percentile(&v, 95.0), Some(95));
        assert_eq!(percentile(&[7], 95.0), Some(7));
    }

    #[test]
    fn windows() {
        assert_eq!(parse_window("1h"), Some(3_600_000));
        assert_eq!(parse_window("24h"), Some(86_400_000));
        assert_eq!(parse_window("7d"), Some(7 * 86_400_000));
        assert_eq!(parse_window("h"), None);
        assert_eq!(parse_window("5x"), None);
        assert_eq!(parse_window("0h"), None);
        assert_eq!(parse_window("12"), None);
    }

    #[test]
    fn computes_counts_rates_and_groups() {
        let now = 1_000_000;
        let mut failed = job("f", JobState::Failed, now - 5000, Some(now - 4000), Some(now - 3000));
        failed.exit_code = Some(3);
        let jobs = vec![
            job("a", JobState::Succeeded, now - 10_000, Some(now - 9_000), Some(now - 7_000)),
            job("b", JobState::Succeeded, now - 10_000, Some(now - 8_000), Some(now - 3_000)),
            failed,
            job("c", JobState::Cancelled, now - 1000, None, Some(now - 500)),
            job("old", JobState::Succeeded, now - 999_000, Some(now - 998_000), Some(now - 997_000)),
        ];
        let names = HashMap::from([("d1".to_string(), "alpha".to_string())]);
        let s = compute(&jobs, now, 100_000, &names);
        assert_eq!(s.total, 4);
        assert_eq!(s.by_state["succeeded"], 2);
        assert_eq!(s.by_state["failed"], 1);
        assert!((s.success_rate.unwrap() - 2.0 / 3.0).abs() < 1e-9);
        assert_eq!(s.duration.count, 3);
        assert_eq!(s.queue_wait.p50_ms, Some(1000));
        assert_eq!(s.by_device[0].name, "alpha");
        assert_eq!(s.by_kind[0].name, "shell");
        assert_eq!(s.top_failures, vec![Failure { reason: "exit code 3".into(), count: 1 }]);
    }

    #[test]
    fn empty_stats_have_no_rate() {
        let s = compute(&[], 10, 10, &HashMap::new());
        assert_eq!(s.total, 0);
        assert_eq!(s.success_rate, None);
        assert_eq!(s.duration.p50_ms, None);
    }
}
