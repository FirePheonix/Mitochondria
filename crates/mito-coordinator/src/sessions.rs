//! Agent sessions: chains of agent jobs, each continuing the one before.
//!
//! A job that `continues` another runs on the same device in the same
//! workspace. The first job of a chain is its root and names the session.

use std::collections::HashMap;

use mito_proto::{Job, JobKind, JobSummary, Session, agents};

use crate::state::Coordinator;

/// Why a continuation was refused.
#[derive(Debug, PartialEq)]
pub enum ContinueError {
    NotFound,
    /// The job cannot be continued now; the message says why.
    Conflict(String),
    Invalid(String),
}

const TITLE_MAX: usize = 120;

fn agent_of(job: &Job) -> Option<(&str, &str)> {
    match &job.spec.kind {
        JobKind::Agent { agent, prompt, .. } => Some((agent, prompt)),
        _ => None,
    }
}

/// The root of `job`'s chain: follow `continues` while the parent still exists.
fn root_of<'a>(by_id: &HashMap<&'a str, &'a Job>, job: &'a Job) -> &'a Job {
    let mut cur = job;
    for _ in 0..by_id.len() {
        match cur.spec.continues.as_deref().and_then(|p| by_id.get(p)) {
            Some(parent) => cur = parent,
            None => break,
        }
    }
    cur
}

fn last_touched_ms(j: &Job) -> i64 {
    [Some(j.created_ms), j.started_ms, j.finished_ms, j.activity.as_ref().map(|a| a.at_ms)].into_iter().flatten().max().unwrap_or(0)
}

fn rfc3339(ms: i64) -> String {
    chrono::DateTime::from_timestamp_millis(ms).map(|t| t.to_rfc3339_opts(chrono::SecondsFormat::Secs, true)).unwrap_or_default()
}

fn clip(s: &str, max: usize) -> String {
    let line = s.split_whitespace().collect::<Vec<_>>().join(" ");
    if line.chars().count() <= max {
        return line;
    }
    let mut t: String = line.chars().take(max - 1).collect();
    t.push('…');
    t
}

/// Jobs in `chain` (any order) sorted oldest first.
fn oldest_first(mut chain: Vec<&Job>) -> Vec<&Job> {
    // A follow-up made in the same millisecond still comes after what it continues.
    let parent: HashMap<&str, &str> = chain.iter().filter_map(|j| Some((j.id.as_str(), j.spec.continues.as_deref()?))).collect();
    let depth = |id: &str| {
        let (mut at, mut n) = (id, 0);
        while let Some(up) = parent.get(at).filter(|_| n < parent.len()) {
            at = up;
            n += 1;
        }
        n
    };
    let depths: HashMap<&str, usize> = chain.iter().map(|j| (j.id.as_str(), depth(&j.id))).collect();
    chain.sort_by(|a, b| a.created_ms.cmp(&b.created_ms).then(depths[a.id.as_str()].cmp(&depths[b.id.as_str()])).then(a.id.cmp(&b.id)));
    chain
}

/// The newest summary anywhere in the chain (given oldest first).
fn chain_summary(chain: &[&Job]) -> Option<JobSummary> {
    chain.iter().rev().find_map(|j| j.summary.clone().filter(|s| !s.text.trim().is_empty()))
}

/// Can the agent resume `job`'s own session?
fn can_resume_natively(job: &Job) -> bool {
    match (agent_of(job), job.agent_session.as_deref()) {
        (Some((agent, _)), Some(session)) => agents::resume_args(agent, session).is_some(),
        _ => false,
    }
}

impl Coordinator {
    /// Agent sessions, the most recently active first.
    pub fn sessions(&self, limit: usize) -> Vec<Session> {
        let jobs = self.jobs(None, usize::MAX);
        let by_id: HashMap<&str, &Job> = jobs.iter().map(|j| (j.id.as_str(), j)).collect();
        let mut chains: HashMap<&str, Vec<&Job>> = HashMap::new();
        for j in &jobs {
            chains.entry(root_of(&by_id, j).id.as_str()).or_default().push(j);
        }
        let mut out = Vec::new();
        for (root_id, chain) in chains {
            let root = by_id[root_id];
            let Some((agent, prompt)) = agent_of(root) else { continue };
            let chain = oldest_first(chain);
            let newest = chain[chain.len() - 1];
            let device_id = newest.device_id.clone().or_else(|| newest.spec.placement.device.clone()).or_else(|| root.device_id.clone());
            let device = device_id.as_deref().and_then(|d| self.device(d));
            let summary = chain_summary(&chain);
            let resumable = newest.state.is_terminal() && device.is_some() && (can_resume_natively(newest) || summary.is_some());
            out.push(Session {
                id: root.id.clone(),
                title: clip(prompt, TITLE_MAX),
                agent: agent.to_string(),
                device_name: device.map(|d| d.info.name),
                device_id,
                state: newest.state,
                jobs: chain.iter().map(|j| j.id.clone()).collect(),
                started_at: rfc3339(root.created_ms),
                updated_at: rfc3339(chain.iter().map(|j| last_touched_ms(j)).max().unwrap_or(0)),
                summary,
                resumable,
                group: newest.spec.group.clone().or_else(|| root.spec.group.clone()),
            });
        }
        // RFC 3339 in UTC sorts as text; the id keeps ties in a stable order.
        out.sort_by(|a, b| b.updated_at.cmp(&a.updated_at).then(b.id.cmp(&a.id)));
        out.truncate(limit);
        out
    }

    /// Start a new job that carries on from `parent_id`: same device, same
    /// workspace, the agent's session resumed (or the earlier summary put in
    /// front of the prompt when the agent cannot resume).
    pub fn continue_job(&self, parent_id: &str, prompt: &str, timeout_secs: Option<u64>) -> Result<Job, ContinueError> {
        self.continue_job_allowing(parent_id, prompt, timeout_secs, &[])
    }

    /// [`Self::continue_job`], with more permissions than it had (see [`agents::allow_args`]).
    pub fn continue_job_allowing(&self, parent_id: &str, prompt: &str, timeout_secs: Option<u64>, allow: &[String]) -> Result<Job, ContinueError> {
        if prompt.trim().is_empty() {
            return Err(ContinueError::Invalid("prompt is empty".into()));
        }
        // Held until the new job exists, so two continues cannot both pass the check.
        let _guard = self.continuing.lock().unwrap_or_else(|e| e.into_inner());
        let jobs = self.jobs(None, usize::MAX);
        let by_id: HashMap<&str, &Job> = jobs.iter().map(|j| (j.id.as_str(), j)).collect();
        let parent = *by_id.get(parent_id).ok_or(ContinueError::NotFound)?;
        let Some((agent, _)) = agent_of(parent) else {
            return Err(ContinueError::Conflict("only agent jobs can be continued".into()));
        };
        if !parent.state.is_terminal() {
            return Err(ContinueError::Conflict(format!("{parent_id} is still {}", parent.state.as_str())));
        }
        let root = root_of(&by_id, parent);
        let chain = oldest_first(jobs.iter().filter(|j| root_of(&by_id, j).id == root.id).collect());
        if let Some(busy) = chain.iter().find(|j| !j.state.is_terminal()) {
            return Err(ContinueError::Conflict(format!(
                "this session already has a continuation in progress ({} is {})",
                busy.id,
                busy.state.as_str()
            )));
        }
        let device = parent
            .device_id
            .clone()
            .ok_or_else(|| ContinueError::Conflict("it never ran on a device, so there is no session to continue".into()))?;
        if self.device(&device).is_none() {
            return Err(ContinueError::Conflict("its device is no longer known to this network".into()));
        }

        let native = parent.agent_session.as_deref().filter(|s| agents::resume_args(agent, s).is_some());
        let mut spec = parent.spec.clone();
        let JobKind::Agent { prompt: spec_prompt, args, .. } = &mut spec.kind else { unreachable!("checked above") };
        args.extend(agents::allow_args(agent, allow).map_err(ContinueError::Invalid)?);
        match native {
            Some(session) => {
                *spec_prompt = prompt.to_string();
                spec.resume_session = Some(session.to_string());
            }
            None => {
                let summary = parent
                    .summary
                    .clone()
                    .filter(|s| !s.text.trim().is_empty())
                    .or_else(|| chain_summary(&chain))
                    .ok_or_else(|| ContinueError::Conflict("this session cannot be resumed: no agent session id and no summary were captured".into()))?;
                *spec_prompt = format!("Earlier in this session:\n{}\n\nNow: {prompt}", summary.text);
                spec.resume_session = None;
            }
        }
        spec.continues = Some(parent.id.clone());
        spec.name = None;
        spec.placement.device = Some(device);
        if let Some(t) = timeout_secs {
            spec.limits.timeout_secs = Some(t);
        }
        self.submit(spec).map_err(|e| ContinueError::Invalid(e.to_string()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_follow_up_in_the_same_millisecond_comes_after_what_it_continues() {
        let job = |id: &str, continues: Option<&str>| -> Job {
            let mut spec = mito_proto::JobSpec::new(JobKind::Agent { agent: "claude".into(), prompt: "x".into(), args: vec![] });
            spec.continues = continues.map(str::to_string);
            serde_json::from_value(serde_json::json!({ "id": id, "spec": spec, "state": "succeeded", "attempt": 1, "created_ms": 5 })).unwrap()
        };
        let (a, b, c) = (job("z", None), job("m", Some("z")), job("a", Some("m")));
        let ids: Vec<&str> = oldest_first(vec![&c, &a, &b]).iter().map(|j| j.id.as_str()).collect();
        assert_eq!(ids, ["z", "m", "a"]);
    }
}
