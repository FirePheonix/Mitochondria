//! End-to-end: a real coordinator (HTTP + WebSocket on localhost) and several
//! simulated devices, each a full worker with its own state directory.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, Instant};

use weft_coordinator::{Config, Coordinator, spawn_local};
use weft_proto::{AgentRequest, Job, JobKind, JobSpec, JobState, Platform, Stream};
use weft_worker::telemetry::{Policy, Simulation};
use weft_worker::{Control, WorkerConfig, WorkerHandle};

const TOKEN: &str = "test-token-0123456789";
const STRESS: &str = env!("CARGO_BIN_EXE_weft-worker");

struct Cluster {
    c: Arc<Coordinator>,
    url: String,
    dirs: Vec<PathBuf>,
}

impl Drop for Cluster {
    fn drop(&mut self) {
        for d in &self.dirs {
            let _ = std::fs::remove_dir_all(d);
        }
    }
}

async fn cluster(grace_ms: i64) -> Cluster {
    let _ = tracing_subscriber::fmt().with_env_filter("warn").with_test_writer().try_init();
    let config = Config { admin_token: Some(TOKEN.into()), heartbeat_ms: 300, orphan_grace_ms: grace_ms, ..Config::default() };
    let (c, url) = spawn_local(config).await.unwrap();
    Cluster { c, url, dirs: vec![] }
}

impl Cluster {
    fn device(&mut self, name: &str, mem_mb: u64) -> WorkerConfig {
        let dir = std::env::temp_dir().join(format!("weft-test-{}-{name}", weft_proto::new_id()));
        self.dirs.push(dir.clone());
        let mut cfg = WorkerConfig::new(dir);
        cfg.coordinator = Some(self.url.clone());
        cfg.token = Some(TOKEN.into());
        cfg.name = Some(name.into());
        cfg.device_id = Some(format!("dev-{name}"));
        cfg.reserve_mb = Some(0);
        cfg.docker = false;
        cfg.sim = Simulation { mem_mb: Some(mem_mb), cpus: Some(4), ..Default::default() };
        cfg.policy = Policy { min_battery: 20.0, only_when_charging: false };
        cfg
    }

    async fn start(&mut self, cfg: WorkerConfig) -> WorkerHandle {
        let id = cfg.device_id.clone().unwrap();
        let h = weft_worker::spawn(cfg);
        let c = self.c.clone();
        wait("device online", 10, || c.device(&id).is_some_and(|d| d.online)).await;
        h
    }

    async fn finished(&self, id: &str, secs: u64) -> Job {
        let c = self.c.clone();
        wait(&format!("job {id} to finish"), secs, || c.job(id).is_some_and(|j| j.state.is_terminal())).await;
        self.c.job(id).unwrap()
    }

    async fn state(&self, id: &str, state: JobState, secs: u64) -> Job {
        let c = self.c.clone();
        wait(&format!("job {id} to be {state:?}"), secs, || c.job(id).is_some_and(|j| j.state == state)).await;
        self.c.job(id).unwrap()
    }

    fn output(&self, id: &str) -> String {
        self.c
            .logs(id, None, 10_000)
            .unwrap()
            .into_iter()
            .filter(|c| c.stream != Stream::System)
            .map(|c| c.data)
            .collect()
    }
}

async fn wait(what: &str, secs: u64, mut ok: impl FnMut() -> bool) {
    let end = Instant::now() + Duration::from_secs(secs);
    while !ok() {
        assert!(Instant::now() < end, "timed out waiting for {what}");
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
}

fn stress(mb: u64, secs: u64, reserve_mb: u64) -> JobSpec {
    let mut s = JobSpec::new(JobKind::Command {
        program: STRESS.into(),
        args: vec!["stress".into(), "--mb".into(), mb.to_string(), "--secs".into(), secs.to_string()],
    });
    s.resources.mem_mb = reserve_mb;
    s
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn runs_a_shell_job_in_an_isolated_workspace() {
    let mut k = cluster(30_000).await;
    let cfg = k.device("laptop", 4000);
    let _w = k.start(cfg).await;

    let script = if cfg!(windows) { "echo hello from %WEFT_JOB_ID% & cd" } else { "echo hello from $WEFT_JOB_ID; pwd" };
    let job = k.c.submit(JobSpec::shell(script)).unwrap();
    let done = k.finished(&job.id, 20).await;
    assert_eq!(done.state, JobState::Succeeded, "{done:?}");
    assert_eq!(done.exit_code, Some(0));
    assert_eq!(done.device_id.as_deref(), Some("dev-laptop"));
    let out = k.output(&job.id);
    assert!(out.contains(&format!("hello from {}", job.id)), "{out}");
    // The working directory is the job's own workspace.
    assert!(out.contains("workspaces") && out.lines().any(|l| l.trim().ends_with(&job.id)), "{out}");

    let failing = k.c.submit(JobSpec::shell("exit 3")).unwrap();
    let done = k.finished(&failing.id, 20).await;
    assert_eq!(done.state, JobState::Failed);
    assert_eq!(done.exit_code, Some(3));
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn spreads_jobs_by_free_memory_and_queues_when_full() {
    let mut k = cluster(30_000).await;
    let (a, b, c) = (k.device("big-a", 1200), k.device("big-b", 1200), k.device("phone", 500));
    let _wa = k.start(a).await;
    let _wb = k.start(b).await;
    let _wc = k.start(c).await;

    let jobs: Vec<Job> = (0..5).map(|_| k.c.submit(stress(1, 4, 500)).unwrap()).collect();
    for j in &jobs {
        k.state(&j.id, JobState::Running, 15).await;
    }
    let mut per_device: HashMap<String, usize> = HashMap::new();
    for j in &jobs {
        *per_device.entry(k.c.job(&j.id).unwrap().device_id.unwrap()).or_default() += 1;
    }
    assert_eq!(per_device.get("dev-big-a"), Some(&2), "{per_device:?}");
    assert_eq!(per_device.get("dev-big-b"), Some(&2), "{per_device:?}");
    assert_eq!(per_device.get("dev-phone"), Some(&1), "{per_device:?}");

    // Everything is full: the sixth waits, and says why.
    let extra = k.c.submit(stress(1, 1, 500)).unwrap();
    tokio::time::sleep(Duration::from_millis(500)).await;
    let waiting = k.c.job(&extra.id).unwrap();
    assert_eq!(waiting.state, JobState::Queued);
    assert!(waiting.pending_reason.unwrap().contains("waiting for 500 MB"));

    // Too big for any device: explained, not silently stuck.
    let huge = k.c.submit(stress(1, 1, 5000)).unwrap();
    tokio::time::sleep(Duration::from_millis(500)).await;
    assert!(k.c.job(&huge.id).unwrap().pending_reason.unwrap().contains("largest device"));
    k.c.cancel(&huge.id).unwrap();

    // Capacity frees up and the queued job runs.
    let done = k.finished(&extra.id, 30).await;
    assert_eq!(done.state, JobState::Succeeded, "{done:?}");
    for j in &jobs {
        assert_eq!(k.finished(&j.id, 30).await.state, JobState::Succeeded);
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn enforces_memory_limits_timeouts_and_cancellation() {
    let mut k = cluster(30_000).await;
    let cfg = k.device("box", 4000);
    let _w = k.start(cfg).await;

    let mut hog = stress(400, 30, 100);
    hog.limits.max_mem_mb = Some(150);
    if let JobKind::Command { args, .. } = &mut hog.kind {
        args.extend(["--ramp-secs".into(), "3".into()]);
    }
    let hog = k.c.submit(hog).unwrap();

    let mut slow = stress(1, 60, 50);
    slow.limits.timeout_secs = Some(2);
    let slow = k.c.submit(slow).unwrap();

    let doomed = k.c.submit(stress(1, 60, 50)).unwrap();
    k.state(&doomed.id, JobState::Running, 10).await;
    k.c.cancel(&doomed.id).unwrap();

    let hog = k.finished(&hog.id, 30).await;
    assert_eq!(hog.state, JobState::MemoryExceeded, "{hog:?}");
    assert!(hog.peak_mem_mb.unwrap() > 150);
    assert_eq!(k.finished(&slow.id, 20).await.state, JobState::TimedOut);
    assert_eq!(k.finished(&doomed.id, 20).await.state, JobState::Cancelled);

    // The device's capacity is released afterwards.
    let c = k.c.clone();
    wait("capacity released", 5, || c.device("box").unwrap().reserved_mb == 0).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn survives_a_network_drop_and_reattaches_running_jobs() {
    let mut k = cluster(20_000).await;
    let cfg = k.device("laptop", 4000);
    let w = k.start(cfg).await;

    let job = k.c.submit(stress(1, 4, 100)).unwrap();
    k.state(&job.id, JobState::Running, 10).await;

    w.ctl.send(Control::Disconnect(Duration::from_millis(1500))).unwrap();
    let orphan = k.state(&job.id, JobState::Orphaned, 10).await;
    assert!(orphan.pending_reason.unwrap().contains("disconnected"));

    // The worker comes back by itself and the job is still its own.
    k.state(&job.id, JobState::Running, 15).await;
    let done = k.finished(&job.id, 20).await;
    assert_eq!(done.state, JobState::Succeeded, "{done:?}");
    assert_eq!(done.attempt, 1);
    assert!(k.output(&job.id).contains("done"));
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn reruns_jobs_elsewhere_when_a_device_stays_gone() {
    let mut k = cluster(1_000).await;
    let cfg = k.device("flaky", 4000);
    let flaky = k.start(cfg).await;

    let job = k.c.submit(stress(1, 3, 100)).unwrap();
    k.state(&job.id, JobState::Running, 10).await;

    let cfg = k.device("steady", 4000);
    let _steady = k.start(cfg).await;
    flaky.ctl.send(Control::Disconnect(Duration::from_secs(6))).unwrap();

    let done = k.finished(&job.id, 30).await;
    assert_eq!(done.state, JobState::Succeeded, "{done:?}");
    assert_eq!(done.attempt, 2);
    assert_eq!(done.device_id.as_deref(), Some("dev-steady"));

    // When the flaky device returns, it is told to drop its stale copy.
    let c = k.c.clone();
    wait("flaky back", 20, || c.device("flaky").is_some_and(|d| d.online)).await;
    assert!(k.c.device("flaky").unwrap().running_jobs.is_empty());
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn respects_battery_policy_and_placement() {
    let mut k = cluster(30_000).await;
    let mut phone = k.device("phone", 6000);
    phone.sim.platform = Some(Platform::Android);
    phone.sim.battery = Some(10.0);
    let _p = k.start(phone).await;
    let laptop = k.device("laptop", 6000);
    let _l = k.start(laptop).await;

    let mut s = JobSpec::shell("echo hi");
    s.placement.platform = Some(Platform::Android);
    let pinned = k.c.submit(s).unwrap();
    let anywhere = k.c.submit(JobSpec::shell("echo hi")).unwrap();

    let done = k.finished(&anywhere.id, 20).await;
    assert_eq!(done.device_id.as_deref(), Some("dev-laptop"));
    tokio::time::sleep(Duration::from_millis(500)).await;
    let waiting = k.c.job(&pinned.id).unwrap();
    assert_eq!(waiting.state, JobState::Queued);
    assert!(waiting.pending_reason.unwrap().contains("battery 10%"));
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn runs_coding_agents_with_their_cli_conventions() {
    let mut k = cluster(30_000).await;
    let mut cfg = k.device("dev", 4000);
    std::fs::create_dir_all(&cfg.data_dir).unwrap();
    // A stand-in for the real `claude` CLI that echoes how it was called.
    let fake = if cfg!(windows) {
        let p = cfg.data_dir.join("fake-claude.cmd");
        std::fs::write(&p, "@echo off\r\necho agent args: %*\r\n").unwrap();
        p
    } else {
        let p = cfg.data_dir.join("fake-claude");
        std::fs::write(&p, "#!/bin/sh\necho \"agent args: $*\"\n").unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&p, std::fs::Permissions::from_mode(0o755)).unwrap();
        }
        p
    };
    cfg.agents = vec![("claude".into(), fake)];
    let _w = k.start(cfg).await;
    assert!(k.c.device("dev").unwrap().info.agents.iter().any(|a| a.kind == "claude"));

    let req = AgentRequest {
        agent: "claude".into(),
        prompt: "summarise the repo".into(),
        args: vec!["--output-format".into(), "json".into()],
        device: None,
        repo: None,
        mem_mb: Some(300),
        timeout_secs: Some(60),
        env: Default::default(),
        unset_env: vec![],
    };
    let job = k.c.submit(req.into_spec()).unwrap();
    let done = k.finished(&job.id, 20).await;
    assert_eq!(done.state, JobState::Succeeded, "{done:?}");
    let out = k.output(&job.id);
    assert!(out.contains("agent args: -p --output-format json"), "{out}");
    assert!(out.contains("summarise the repo"), "{out}");

    // An agent no device has stays queued with a reason.
    let mut codex = JobSpec::new(JobKind::Agent { agent: "nonexistent-agent".into(), prompt: "x".into(), args: vec![] });
    codex.resources.mem_mb = 100;
    let j = k.c.submit(codex).unwrap();
    tokio::time::sleep(Duration::from_millis(400)).await;
    assert!(k.c.job(&j.id).unwrap().pending_reason.unwrap().contains("not installed"));
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn pairs_with_a_code_and_refuses_bad_tokens() {
    let mut k = cluster(30_000).await;
    let (code, _) = k.c.new_pairing_code();
    let mut cfg = k.device("new-phone", 3000);
    cfg.token = None;
    cfg.pair_code = Some(code.clone());
    let token_file = cfg.data_dir.join("token");
    let _w = k.start(cfg).await;
    let saved = std::fs::read_to_string(&token_file).unwrap();
    assert!(k.c.check_token(&saved));
    // Codes are single use.
    assert!(k.c.pair(&code, "again").is_err());

    let mut bad = k.device("intruder", 3000);
    bad.token = Some("wrong".into());
    let h = weft_worker::spawn(bad);
    let res = tokio::time::timeout(Duration::from_secs(10), h.task).await.unwrap().unwrap();
    assert!(res.unwrap_err().to_string().contains("invalid token"));
    assert!(k.c.device("intruder").is_none());
}

/// Talks to the real Claude Code CLI. Run with `cargo test -- --ignored`.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore]
async fn real_claude_code_agent() {
    let mut k = cluster(30_000).await;
    let mut cfg = k.device("real", 8000);
    cfg.sim = Simulation::default();
    let _w = k.start(cfg).await;
    let mut spec = AgentRequest {
        agent: "claude".into(),
        prompt: "Reply with exactly the word PONG and nothing else.".into(),
        args: vec![],
        device: None,
        repo: None,
        mem_mb: Some(512),
        timeout_secs: Some(180),
        env: Default::default(),
        // Use the CLI's own login rather than whatever key the test shell has.
        unset_env: vec!["ANTHROPIC_API_KEY".into()],
    }
    .into_spec();
    spec.max_retries = 0;
    let job = k.c.submit(spec).unwrap();
    let done = k.finished(&job.id, 200).await;
    println!("{}", k.output(&job.id));
    assert_eq!(done.state, JobState::Succeeded, "{done:?}");
    assert!(k.output(&job.id).contains("PONG"));
}
