//! A schedule on a real coordinator and a real worker starts real jobs.

use std::time::{Duration, Instant};

use mito_coordinator::schedules::Caller;
use mito_coordinator::{Config, spawn_local};
use mito_proto::schedule::{Conditions, NewSchedule, RunOutcome, SCHEDULE_ENV, ScheduleKind, ScheduleState};
use mito_proto::{JobSpec, JobState};
use mito_worker::telemetry::{Policy, Simulation};
use mito_worker::{WorkerConfig, spawn};

const TOKEN: &str = "test-token-0123456789";

async fn wait(what: &str, secs: u64, mut ok: impl FnMut() -> bool) {
    let end = Instant::now() + Duration::from_secs(secs);
    while !ok() {
        assert!(Instant::now() < end, "timed out waiting for {what}");
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn an_every_schedule_fires_real_jobs() {
    let config = Config { admin_token: Some(TOKEN.into()), heartbeat_ms: 300, ..Config::default() };
    let (c, url) = spawn_local(config).await.unwrap();

    let dir = std::env::temp_dir().join(format!("mito-test-{}-sched", mito_proto::new_id()));
    let mut cfg = WorkerConfig::new(dir.clone());
    cfg.coordinator = Some(url);
    cfg.token = Some(TOKEN.into());
    cfg.name = Some("laptop".into());
    cfg.device_id = Some("dev-laptop".into());
    cfg.reserve_mb = Some(0);
    cfg.docker = false;
    cfg.sim = Simulation { mem_mb: Some(4000), cpus: Some(4), ..Default::default() };
    cfg.policy = Policy { min_battery: 20.0, only_when_charging: false };
    let _worker = spawn(cfg);
    let c2 = c.clone();
    wait("device online", 10, || c2.device("dev-laptop").is_some_and(|d| d.online)).await;

    let mut spec = JobSpec::shell("echo scheduled-hello");
    spec.placement.device = Some("laptop".into());
    let sched = c
        .schedules
        .create(
            NewSchedule {
                name: Some("hello".into()),
                spec,
                kind: ScheduleKind::Every,
                expr: "1s".into(),
                timezone: Some("UTC".into()),
                jitter_secs: None,
                if_unavailable: None,
                wait_limit_secs: None,
                if_still_running: None,
                conditions: Conditions::default(),
                expires_ms: None,
                created_via: Some("api".into()),
                parent_job_id: None,
            },
            &Caller { admin: true, owner: "admin:test".into() },
        )
        .unwrap();

    // At least two runs, each a normal job that succeeds on the worker.
    let c3 = c.clone();
    let id = sched.id.clone();
    wait("two runs", 20, || c3.schedules.runs(&id, 10).unwrap().iter().filter(|r| r.outcome == RunOutcome::Started).count() >= 2).await;
    let runs = c.schedules.runs(&sched.id, 10).unwrap();
    for r in runs.iter().filter(|r| r.outcome == RunOutcome::Started) {
        let job_id = r.job_id.clone().unwrap();
        let c4 = c.clone();
        let j = job_id.clone();
        wait("job to finish", 20, || c4.job(&j).is_some_and(|j| j.state.is_terminal())).await;
        let job = c.job(&job_id).unwrap();
        assert_eq!(job.state, JobState::Succeeded);
        assert_eq!(job.spec.env.get(SCHEDULE_ENV), Some(&sched.id));
        let out: String = c.logs(&job_id, None, 100).unwrap().into_iter().map(|c| c.data).collect();
        assert!(out.contains("scheduled-hello"), "output was {out:?}");
    }
    let s = c.schedules.get(&sched.id).unwrap();
    assert_eq!(s.state, ScheduleState::Active);
    assert!(s.run_count >= 2);
    let _ = std::fs::remove_dir_all(dir);
}
