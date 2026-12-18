//! Runs and their mail: who is in a run, whether its orchestrator is still
//! there, and messages between its agents (agent to agent, across devices).
//!
//! A run is one orchestrator session and every job it started: the jobs
//! whose `spec.group` is the run's id. The orchestrator is a `mito mcp`
//! session that heartbeats, or a job itself.

use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use anyhow::{Result, bail};
use mito_proto::{Job, JobKind, Message, Peer, RunHeartbeat, RunView, now_ms};

use super::Coordinator;

/// An orchestrator is alive while its last heartbeat is younger than this.
pub const ALIVE_MS: i64 = 30_000;
/// The orchestrator's address in a run.
pub const ORCHESTRATOR: &str = "orchestrator";
/// Everyone in the run but the sender.
pub const EVERYONE: &str = "run";
/// A person, from the CLI or the apps.
pub const USER: &str = "user";

#[derive(Clone, Debug)]
pub(crate) struct Beat {
    pub hb: RunHeartbeat,
    pub first_ms: i64,
    pub last_ms: i64,
}

#[derive(Default)]
pub(crate) struct Mail {
    pub messages: Vec<Message>,
    /// (run, reader) -> the last message id read.
    pub read: HashMap<(String, String), u64>,
    pub beats: HashMap<String, Beat>,
}

impl Mail {
    pub fn load(db: &crate::db::Db) -> Result<Mail> {
        let mut m = Mail { messages: db.messages()?, ..Default::default() };
        for (run, reader, last) in db.reads()? {
            m.read.insert((run, reader), last);
        }
        Ok(m)
    }

    fn next_id(&self) -> u64 {
        self.messages.last().map_or(1, |m| m.id + 1)
    }

    /// Messages for `reader` after `after`: sent to it, to everyone (but not
    /// by it), and for the orchestrator's job also those to `orchestrator`.
    fn for_reader<'a>(&'a self, run: &'a str, reader: &'a str, is_orchestrator: bool, after: u64) -> impl Iterator<Item = &'a Message> + 'a {
        self.messages.iter().filter(move |m| {
            m.run == run
                && m.id > after
                && (m.to == reader || (m.to == EVERYONE && m.from != reader) || (is_orchestrator && m.to == ORCHESTRATOR && m.from != reader))
        })
    }
}

fn agent_of(job: &Job) -> String {
    match &job.spec.kind {
        JobKind::Agent { agent, .. } => agent.clone(),
        JobKind::Command { program, .. } => program.clone(),
        JobKind::Shell { .. } => "shell".into(),
    }
}

fn title_of(job: &Job) -> String {
    // An agent's task says more than its default name ("claude agent").
    let t = match &job.spec.kind {
        JobKind::Agent { prompt, .. } => prompt.clone(),
        k => job.spec.name.clone().unwrap_or_else(|| k.summary()),
    };
    let t = t.lines().next().unwrap_or_default().trim().to_string();
    if t.chars().count() > 80 { format!("{}…", t.chars().take(79).collect::<String>()) } else { t }
}

impl Coordinator {
    fn mail(&self) -> std::sync::MutexGuard<'_, Mail> {
        self.mail.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Whether a job (calling with its own token) may use `run`: it is in
    /// it, it orchestrates it, or one of its children is in it. A run nobody
    /// has used yet may be started by any job.
    pub fn may_reach(&self, job: &str, run: &str) -> bool {
        if self.job(job).is_some_and(|j| j.spec.group.as_deref() == Some(run)) {
            return true;
        }
        if let Some(b) = self.mail().beats.get(run) {
            return b.hb.job_id.as_deref() == Some(job);
        }
        let jobs = self.run_jobs(run);
        jobs.is_empty() || jobs.iter().any(|j| j.spec.parent.as_deref() == Some(job))
    }

    /// The orchestrator of `run` says it is still there.
    pub fn heartbeat(&self, run: &str, hb: RunHeartbeat) {
        let now = now_ms();
        let mut m = self.mail();
        let first_ms = m.beats.get(run).map_or(now, |b| b.first_ms);
        m.beats.insert(run.to_string(), Beat { hb, first_ms, last_ms: now });
    }

    fn run_jobs(&self, run: &str) -> Vec<Job> {
        let mut v: Vec<Job> = self.lock().jobs.values().filter(|e| e.job.spec.group.as_deref() == Some(run)).map(|e| e.job.clone()).collect();
        v.sort_by(|a, b| a.created_ms.cmp(&b.created_ms).then(a.id.cmp(&b.id)));
        v
    }

    fn device_name(&self, id: Option<&str>) -> Option<String> {
        let id = id?;
        Some(self.lock().devices.get(id).map_or_else(|| id.to_string(), |d| d.info.name.clone()))
    }

    /// The orchestrator's own job id when it is itself a job.
    fn orchestrator_job(&self, run: &str) -> Option<String> {
        self.mail().beats.get(run).and_then(|b| b.hb.job_id.clone())
    }

    fn view(&self, run: &str, jobs: &[Job]) -> RunView {
        let now = now_ms();
        let beat = self.mail().beats.get(run).cloned();
        let orchestrator_job = beat.as_ref().and_then(|b| b.hb.job_id.clone());
        let job_alive = orchestrator_job.as_deref().and_then(|id| self.job(id)).is_some_and(|j| j.state.is_active());
        let mut v = RunView {
            id: run.to_string(),
            agent: beat.as_ref().and_then(|b| b.hb.agent.clone()),
            device: beat.as_ref().and_then(|b| b.hb.device.clone()),
            orchestrator_job: orchestrator_job.clone(),
            alive: job_alive || beat.as_ref().is_some_and(|b| now - b.last_ms < ALIVE_MS),
            last_seen_ms: beat.as_ref().map(|b| b.last_ms),
            started_ms: jobs.iter().map(|j| j.created_ms).chain(beat.as_ref().map(|b| b.first_ms)).min().unwrap_or(now),
            queued: 0,
            running: 0,
            succeeded: 0,
            failed: 0,
            cancelled: 0,
            unread: 0,
            jobs: jobs.iter().map(|j| j.id.clone()).collect(),
        };
        for j in jobs {
            use mito_proto::JobState::*;
            match j.state {
                Queued => v.queued += 1,
                Assigned | Running | Paused | Orphaned => v.running += 1,
                Succeeded => v.succeeded += 1,
                Failed | TimedOut | MemoryExceeded => v.failed += 1,
                Cancelled => v.cancelled += 1,
            }
        }
        let m = self.mail();
        let after = m.read.get(&(run.to_string(), ORCHESTRATOR.to_string())).copied().unwrap_or(0);
        v.unread = m.for_reader(run, ORCHESTRATOR, true, after).count() as u32;
        v
    }

    /// Every run, the most recently active first.
    pub fn runs(&self) -> Vec<RunView> {
        // A session that never started anything has no run worth listing
        // (every agent with mito installed beats, used or not).
        let mut ids: Vec<String> = self.lock().jobs.values().filter_map(|e| e.job.spec.group.clone()).collect();
        ids.sort();
        ids.dedup();
        let mut v: Vec<RunView> = ids.iter().map(|id| self.view(id, &self.run_jobs(id))).collect();
        v.sort_by_key(|r| std::cmp::Reverse(r.last_seen_ms.unwrap_or(r.started_ms).max(r.started_ms)));
        v
    }

    pub fn run_view(&self, run: &str) -> Option<RunView> {
        let jobs = self.run_jobs(run);
        if jobs.is_empty() && !self.mail().beats.contains_key(run) {
            return None;
        }
        Some(self.view(run, &jobs))
    }

    /// The agents of a run: its orchestrator first, then its jobs.
    pub fn peers(&self, run: &str) -> Vec<Peer> {
        let mut out = Vec::new();
        let orchestrator_job = self.orchestrator_job(run);
        if orchestrator_job.is_none()
            && let Some(view) = self.run_view(run)
            && view.last_seen_ms.is_some()
        {
            out.push(Peer {
                id: ORCHESTRATOR.into(),
                agent: view.agent.unwrap_or_else(|| "agent".into()),
                device: view.device,
                state: if view.alive { "alive".into() } else { "stopped".into() },
                title: "orchestrator".into(),
                parent: None,
            });
        }
        for j in self.run_jobs(run) {
            out.push(Peer {
                id: j.id.clone(),
                agent: agent_of(&j),
                device: self.device_name(j.device_id.as_deref()),
                state: j.state.as_str().to_string(),
                title: if orchestrator_job.as_deref() == Some(j.id.as_str()) { format!("orchestrator: {}", title_of(&j)) } else { title_of(&j) },
                parent: j.spec.parent.clone(),
            });
        }
        out
    }

    /// Send a message within `run`. `from` is the caller's job when it calls
    /// with a job's own token, else `orchestrator` or `user`. `to` may be a
    /// job id, `parent`, `orchestrator`, `user` or `run`.
    pub fn send_message(&self, run: &str, from: &str, to: &str, text: &str) -> Result<Message> {
        let text = text.trim();
        if text.is_empty() {
            bail!("the message is empty");
        }
        if text.chars().count() > mito_proto::MESSAGE_MAX_CHARS {
            bail!("a message is at most {} characters", mito_proto::MESSAGE_MAX_CHARS);
        }
        let jobs = self.run_jobs(run);
        let in_run = |id: &str| jobs.iter().any(|j| j.id == id);
        if self.run_view(run).is_none() {
            bail!("no run {run}");
        }
        let to = match to.trim() {
            "parent" => match jobs.iter().find(|j| j.id == from) {
                Some(j) => j.spec.parent.clone().filter(|p| in_run(p)).unwrap_or_else(|| ORCHESTRATOR.into()),
                None => bail!("only a job has a parent"),
            },
            t @ (ORCHESTRATOR | EVERYONE | USER) => t.to_string(),
            id if in_run(id) => id.to_string(),
            other => bail!("{other} is not in run {run}: send to a job id from mito_peers, parent, orchestrator or run"),
        };
        let mut m = self.mail();
        let msg = Message { id: m.next_id(), run: run.into(), from: from.into(), to, text: text.into(), sent_ms: now_ms() };
        self.db().add_message(&msg)?;
        m.messages.push(msg.clone());
        drop(m);
        self.mail_notify.notify_waiters();
        Ok(msg)
    }

    /// Unread messages for `reader` in `run`, marked read.
    pub fn inbox(&self, run: &str, reader: &str) -> Vec<Message> {
        let is_orchestrator = reader == ORCHESTRATOR || self.orchestrator_job(run).as_deref() == Some(reader);
        let key = (run.to_string(), reader.to_string());
        let mut m = self.mail();
        let after = m.read.get(&key).copied().unwrap_or(0);
        let out: Vec<Message> = m.for_reader(run, reader, is_orchestrator, after).cloned().collect();
        if let Some(last) = out.last().map(|x| x.id) {
            m.read.insert(key, last);
            let _ = self.db().set_read(run, reader, last);
        }
        out
    }

    /// [`Self::inbox`], waiting up to `wait` for something to arrive.
    pub async fn wait_inbox(self: &Arc<Self>, run: &str, reader: &str, wait: Duration) -> Vec<Message> {
        let deadline = tokio::time::Instant::now() + wait;
        loop {
            let notified = self.mail_notify.notified();
            let got = self.inbox(run, reader);
            if !got.is_empty() || tokio::time::Instant::now() >= deadline {
                return got;
            }
            let _ = tokio::time::timeout_at(deadline, notified).await;
        }
    }

    /// Every message of a run, for people reading along.
    pub fn messages(&self, run: &str) -> Vec<Message> {
        self.mail().messages.iter().filter(|m| m.run == run).cloned().collect()
    }

    /// Run a job again from the start: a new job with the same spec, in the
    /// same run and with the same parent, optionally on another device.
    pub fn restart_job(&self, id: &str, device: Option<String>) -> Result<Job> {
        let Some(old) = self.job(id) else { bail!("no job {id}") };
        if !old.state.is_terminal() {
            bail!("{id} is still {}: cancel it first", old.state.as_str());
        }
        let mut spec = old.spec.clone();
        spec.continues = None;
        spec.resume_session = None;
        if let Some(d) = device {
            spec.placement.device = Some(d);
        }
        self.submit(spec)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Config, Coordinator};
    use mito_proto::JobSpec;

    fn coord() -> Arc<Coordinator> {
        Coordinator::new(Config::default()).unwrap()
    }

    fn agent_in(c: &Coordinator, run: &str, parent: Option<&str>) -> Job {
        let mut s = JobSpec::new(JobKind::Agent { agent: "claude".into(), prompt: "Write the README for mito-proto".into(), args: vec![] });
        s.group = Some(run.into());
        s.parent = parent.map(str::to_string);
        c.submit(s).unwrap()
    }

    #[test]
    fn a_run_is_its_jobs_and_its_heartbeat() {
        let c = coord();
        assert!(c.run_view("r1").is_none());
        let a = agent_in(&c, "r1", None);
        c.heartbeat("r1", RunHeartbeat { agent: Some("claude-code".into()), device: Some("laptop".into()), job_id: None });
        let r = c.run_view("r1").unwrap();
        assert!(r.alive);
        assert_eq!((r.queued, r.jobs.clone()), (1, vec![a.id.clone()]));
        assert_eq!(r.agent.as_deref(), Some("claude-code"));
        let peers = c.peers("r1");
        assert_eq!(peers[0].id, ORCHESTRATOR);
        assert_eq!(peers[1].id, a.id);
        assert_eq!(peers[1].title, "Write the README for mito-proto");
        assert_eq!(c.runs().len(), 1);
        // A session that only beats, having started nothing, isn't listed.
        c.heartbeat("idle", RunHeartbeat { agent: Some("codex".into()), device: None, job_id: None });
        assert_eq!(c.runs().len(), 1);
    }

    #[test]
    fn a_job_reaches_its_own_run_the_run_it_orchestrates_and_no_other() {
        let c = coord();
        let a = agent_in(&c, "r1", None);
        let other = agent_in(&c, "r2", None);
        assert!(c.may_reach(&a.id, "r1"));
        assert!(!c.may_reach(&a.id, "r2"));
        // a starts a run of its own and heartbeats it: it is that run's orchestrator.
        assert!(c.may_reach(&a.id, "fresh"));
        c.heartbeat("fresh", RunHeartbeat { job_id: Some(a.id.clone()), ..Default::default() });
        assert!(c.may_reach(&a.id, "fresh"));
        assert!(!c.may_reach(&other.id, "fresh"));
        // Its children in another run let it in there too.
        agent_in(&c, "r3", Some(&a.id));
        assert!(c.may_reach(&a.id, "r3"));
    }

    #[test]
    fn a_stale_heartbeat_means_the_orchestrator_stopped() {
        let c = coord();
        agent_in(&c, "r1", None);
        c.heartbeat("r1", RunHeartbeat::default());
        c.mail().beats.get_mut("r1").unwrap().last_ms -= ALIVE_MS + 1;
        assert!(!c.run_view("r1").unwrap().alive);
    }

    #[test]
    fn messages_go_to_one_agent_its_parent_or_everyone_and_are_read_once() {
        let c = coord();
        let a = agent_in(&c, "r1", None);
        let b = agent_in(&c, "r1", Some(&a.id));
        let other = agent_in(&c, "r2", None);

        // b asks its parent; a reads it once.
        let m = c.send_message("r1", &b.id, "parent", "Which branch?").unwrap();
        assert_eq!(m.to, a.id);
        assert_eq!(c.inbox("r1", &a.id).len(), 1);
        assert!(c.inbox("r1", &a.id).is_empty());

        // a's own parent is the orchestrator.
        assert_eq!(c.send_message("r1", &a.id, "parent", "b needs a branch").unwrap().to, ORCHESTRATOR);
        assert_eq!(c.run_view("r1").unwrap().unread, 1);
        assert_eq!(c.inbox("r1", ORCHESTRATOR)[0].text, "b needs a branch");
        assert_eq!(c.run_view("r1").unwrap().unread, 0);

        // To everyone: both jobs get it, not the sender.
        c.send_message("r1", ORCHESTRATOR, EVERYONE, "use main").unwrap();
        assert_eq!(c.inbox("r1", &a.id).len(), 1);
        assert_eq!(c.inbox("r1", &b.id).len(), 1);
        assert!(c.inbox("r1", ORCHESTRATOR).is_empty());

        // Nobody outside the run is reachable, and empty messages are refused.
        assert!(c.send_message("r1", &a.id, &other.id, "hi").is_err());
        assert!(c.send_message("r1", &a.id, ORCHESTRATOR, "  ").is_err());
        assert!(c.send_message("nope", ORCHESTRATOR, EVERYONE, "hi").is_err());
    }

    #[test]
    fn mail_survives_a_restart() {
        let dir = std::env::temp_dir().join(format!("mito-mail-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let cfg = || Config { db_path: Some(dir.join("mito.db")), ..Default::default() };
        let c = Coordinator::new(cfg()).unwrap();
        let a = agent_in(&c, "r1", None);
        c.send_message("r1", ORCHESTRATOR, &a.id, "one").unwrap();
        c.send_message("r1", ORCHESTRATOR, &a.id, "two").unwrap();
        assert_eq!(c.inbox("r1", &a.id).len(), 2);
        c.send_message("r1", ORCHESTRATOR, &a.id, "three").unwrap();
        drop(c);
        let c = Coordinator::new(cfg()).unwrap();
        let unread = c.inbox("r1", &a.id);
        assert_eq!(unread.iter().map(|m| m.text.as_str()).collect::<Vec<_>>(), ["three"]);
        assert_eq!(c.messages("r1").len(), 3);
        drop(c);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn waiting_on_the_inbox_returns_when_a_message_arrives() {
        let c = coord();
        let a = agent_in(&c, "r1", None);
        let c2 = c.clone();
        let id = a.id.clone();
        let waiter = tokio::spawn(async move { c2.wait_inbox("r1", &id, Duration::from_secs(10)).await });
        tokio::time::sleep(Duration::from_millis(50)).await;
        c.send_message("r1", ORCHESTRATOR, &a.id, "go").unwrap();
        let got = tokio::time::timeout(Duration::from_secs(2), waiter).await.unwrap().unwrap();
        assert_eq!(got[0].text, "go");
        assert!(c.wait_inbox("r1", &a.id, Duration::from_millis(30)).await.is_empty());
    }

    #[test]
    fn restart_runs_a_finished_job_again_in_its_run() {
        let c = coord();
        let a = agent_in(&c, "r1", None);
        assert!(c.restart_job(&a.id, None).is_err(), "still queued");
        c.cancel(&a.id).unwrap();
        let b = c.restart_job(&a.id, Some("desktop".into())).unwrap();
        assert_ne!(b.id, a.id);
        assert_eq!(b.spec.group.as_deref(), Some("r1"));
        assert_eq!(b.spec.placement.device.as_deref(), Some("desktop"));
    }
}
