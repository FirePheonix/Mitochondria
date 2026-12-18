//! Failure injection against a real coordinator and real workers: dropped
//! connections, dead devices, restarts, flapping links and cancel races.

mod common;

use std::sync::{Arc, Mutex};
use std::time::Duration;

use common::*;
use mito_proto::{CoordMsg, Event, ExitReason, JobKind, JobSpec, JobState, WorkerMsg};
use mito_worker::Control;

/// Record every job event for `job_id` (from the moment of the call).
fn record(k: &Cluster, job_id: Arc<Mutex<Option<String>>>) -> Arc<Mutex<Vec<mito_proto::Job>>> {
    let mut rx = k.c.subscribe();
    let seen = Arc::new(Mutex::new(Vec::new()));
    let out = seen.clone();
    tokio::spawn(async move {
        while let Ok(ev) = rx.recv().await {
            if let Event::Job { job } = ev {
                let want = job_id.lock().unwrap().clone();
                if want.as_deref().is_none_or(|w| w == job.id) {
                    out.lock().unwrap().push(*job);
                }
            }
        }
    });
    seen
}

fn terminal_events(seen: &Mutex<Vec<mito_proto::Job>>) -> usize {
    seen.lock().unwrap().iter().filter(|j| j.state.is_terminal()).count()
}

// 1. A short network drop: the job carries on and nothing is lost or repeated.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn drop_and_reconnect_before_grace_keeps_output_exact() {
    let mut k = cluster(20_000).await;
    let cfg = k.device("laptop", 4000);
    let w = k.start(cfg).await;

    let job = k.c.submit(ticker(8, 100)).unwrap();
    k.state(&job.id, JobState::Running, 10).await;
    wait("first ticks", 10, || tick_numbers(&k.chunks(&job.id)).len() >= 5).await;

    w.ctl.send(Control::Disconnect(Duration::from_millis(1500))).unwrap();
    k.state(&job.id, JobState::Orphaned, 10).await;
    k.state(&job.id, JobState::Running, 15).await;

    let done = k.finished(&job.id, 30).await;
    assert_eq!(done.state, JobState::Succeeded, "{done:?}");
    assert_eq!(done.attempt, 1, "the job must not have been re-queued");
    let chunks = k.chunks(&job.id);
    assert_seq_contiguous(&chunks);
    assert_ticks_exact(&chunks);
    assert!(k.output(&job.id).contains("done"));
}

// 2. The device stays away past the grace: the job reruns elsewhere and the
// original device's late result is ignored.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn late_result_from_a_replaced_attempt_is_ignored() {
    let mut k = cluster(800).await;
    let cfg = k.device("flaky", 4000);
    let flaky = k.start(cfg).await;

    let id = Arc::new(Mutex::new(None));
    let seen = record(&k, id.clone());
    // Long enough that it is still running on flaky after steady has joined,
    // even on a loaded machine, and shorter than flaky's absence, so flaky
    // comes back holding a finished copy.
    let job = k.c.submit(ticker(5, 100)).unwrap();
    *id.lock().unwrap() = Some(job.id.clone());
    k.state(&job.id, JobState::Running, 10).await;

    let cfg = k.device("steady", 4000);
    let _steady = k.start(cfg).await;
    flaky.ctl.send(Control::Disconnect(Duration::from_secs(8))).unwrap();

    let done = k.finished(&job.id, 30).await;
    assert_eq!(done.state, JobState::Succeeded, "{done:?}");
    assert_eq!(done.attempt, 2);
    assert_eq!(done.device_id.as_deref(), Some("dev-steady"));

    // The flaky device comes back holding a finished copy of attempt 1.
    let c = k.c.clone();
    wait("flaky back", 20, || c.device("flaky").is_some_and(|d| d.online)).await;
    tokio::time::sleep(Duration::from_millis(1200)).await; // let its outbox drain
    let after = k.c.job(&job.id).unwrap();
    assert_eq!(after.state, JobState::Succeeded, "late result flipped the state: {after:?}");
    assert_eq!(after.device_id.as_deref(), Some("dev-steady"));
    assert_eq!(after.attempt, 2);
    assert_eq!(terminal_events(&seen), 1, "more than one final state was published");
    assert!(k.c.device("flaky").unwrap().running_jobs.is_empty());
    assert_seq_contiguous(&k.chunks(&job.id));
}

// 3. A worker that dies for good: retries are bounded and the end is explained.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn killed_workers_exhaust_retries_into_a_terminal_failure() {
    let mut k = cluster(700).await;
    let cfg = k.device("a", 4000);
    let a = k.start(cfg).await;

    let mut none = stress(1, 30, 100);
    none.max_retries = 0;
    let mut one = stress(1, 30, 100);
    one.max_retries = 1;
    let none = k.c.submit(none).unwrap();
    let one = k.c.submit(one).unwrap();
    k.state(&none.id, JobState::Running, 10).await;
    k.state(&one.id, JobState::Running, 10).await;

    let cfg = k.device("b", 4000);
    let b = k.start(cfg).await;
    a.ctl.send(Control::Shutdown).unwrap();

    let f = k.finished(&none.id, 20).await;
    assert_eq!(f.state, JobState::Failed, "{f:?}");
    assert_eq!(f.attempt, 1);
    assert!(f.error.as_deref().unwrap_or("").contains("no retries"), "{f:?}");

    // The retry goes to b...
    wait("attempt 2 on b", 20, || {
        k.c.job(&one.id).is_some_and(|j| j.attempt == 2 && j.state == JobState::Running && j.device_id.as_deref() == Some("dev-b"))
    })
    .await;
    // ...and when b dies too there is nothing left to try.
    b.ctl.send(Control::Shutdown).unwrap();
    let f = k.finished(&one.id, 20).await;
    assert_eq!(f.state, JobState::Failed, "{f:?}");
    assert_eq!(f.attempt, 2, "retries exceeded max_retries");
    assert!(f.error.is_some() && f.pending_reason.is_none(), "{f:?}");
    assert!(k.c.device("a").unwrap().running_jobs.is_empty());
    // And it stays that way.
    tokio::time::sleep(Duration::from_millis(1500)).await;
    assert_eq!(k.c.job(&one.id).unwrap().state, JobState::Failed);
    assert_eq!(k.c.job(&none.id).unwrap().state, JobState::Failed);
}

// 7. A flapping link: still one assignment, still exact output.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_flapping_connection_never_double_assigns_a_job() {
    let mut k = cluster(30_000).await;
    let cfg = k.device("flap", 4000);
    let flap = k.start(cfg).await;
    let cfg = k.device("other", 4000);
    let _other = k.start(cfg).await;

    let id = Arc::new(Mutex::new(None));
    let seen = record(&k, id.clone());
    let mut spec = ticker(12, 100);
    spec.placement.device = Some("flap".into());
    let job = k.c.submit(spec).unwrap();
    *id.lock().unwrap() = Some(job.id.clone());
    k.state(&job.id, JobState::Running, 10).await;

    for round in 0..10 {
        flap.ctl.send(Control::Disconnect(Duration::from_millis(50))).unwrap();
        let c = k.c.clone();
        wait(&format!("flap {round} offline"), 10, || c.device("flap").is_some_and(|d| !d.online)).await;
        wait(&format!("flap {round} online"), 15, || c.device("flap").is_some_and(|d| d.online)).await;
        // The job is on at most one device at any moment.
        let holders = k.c.devices().into_iter().filter(|d| d.running_jobs.contains(&job.id)).count();
        assert!(holders <= 1, "job held by {holders} devices");
        assert!(k.c.device("other").unwrap().running_jobs.is_empty());
    }

    let done = k.finished(&job.id, 40).await;
    assert_eq!(done.state, JobState::Succeeded, "{done:?}");
    assert_eq!(done.attempt, 1);
    assert_eq!(done.device_id.as_deref(), Some("dev-flap"));
    for j in seen.lock().unwrap().iter() {
        assert!(j.device_id.is_none() || j.device_id.as_deref() == Some("dev-flap"), "assigned elsewhere: {j:?}");
    }
    assert_eq!(terminal_events(&seen), 1);
    let chunks = k.chunks(&job.id);
    assert_seq_contiguous(&chunks);
    assert_ticks_exact(&chunks);
}

// 8a. Cancel while the job is Assigned (the device has not said it started).
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn cancel_while_assigned_before_the_worker_starts_it() {
    let k = cluster(30_000).await;
    let mut dev = RawDev::join(&k.url, TOKEN, "dev-raw", 4000, vec![]).await.unwrap();
    let job = k.c.submit(stress(1, 30, 100)).unwrap();
    let (got, _) = dev.next_start(10_000).await.expect("StartJob");
    assert_eq!(got, job.id);
    assert_eq!(k.c.job(&job.id).unwrap().state, JobState::Assigned);

    k.c.cancel(&job.id).unwrap();
    // The device is told to cancel; the state waits for its answer.
    let mut told = false;
    while let Some(m) = dev.recv(2_000).await {
        if matches!(m, CoordMsg::CancelJob { ref job_id } if *job_id == job.id) {
            told = true;
            break;
        }
    }
    assert!(told, "the device was never told to cancel");
    // A start that races the cancel must not resurrect the job.
    dev.send(&WorkerMsg::JobStarted { job_id: job.id.clone(), pid: Some(1) }).await;
    dev.send(&WorkerMsg::JobExited { job_id: job.id.clone(), outcome: exited(ExitReason::Cancelled, None) }).await;
    let done = k.finished(&job.id, 10).await;
    assert_eq!(done.state, JobState::Cancelled, "{done:?}");
    let c = k.c.clone();
    wait("capacity freed", 5, || c.device("dev-raw").unwrap().reserved_mb == 0).await;
}

// 8a'. ... and if that device never answers at all, the cancel still lands.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn cancel_of_an_assigned_job_on_a_device_that_goes_silent() {
    let k = cluster(500).await;
    let dev = RawDev::join(&k.url, TOKEN, "dev-mute", 4000, vec![]).await.unwrap();
    let mut dev = dev;
    let job = k.c.submit(stress(1, 30, 100)).unwrap();
    dev.next_start(10_000).await.expect("StartJob");
    k.c.cancel(&job.id).unwrap();
    dev.close().await;
    let done = k.finished(&job.id, 20).await;
    assert_eq!(done.state, JobState::Cancelled, "{done:?}");
}

// 8b. Cancel while the worker is offline, then the worker comes back.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn cancel_while_the_worker_is_offline_stops_the_stale_copy() {
    let mut k = cluster(30_000).await;
    let cfg = k.device("laptop", 4000);
    let w = k.start(cfg).await;
    let job = k.c.submit(stress(1, 60, 100)).unwrap();
    k.state(&job.id, JobState::Running, 10).await;

    w.ctl.send(Control::Disconnect(Duration::from_secs(2))).unwrap();
    k.state(&job.id, JobState::Orphaned, 10).await;
    let cancelled = k.c.cancel(&job.id).unwrap();
    assert_eq!(cancelled.state, JobState::Cancelled, "{cancelled:?}");

    let c = k.c.clone();
    wait("worker back", 15, || c.device("laptop").is_some_and(|d| d.online)).await;
    let mut status = w.status.clone();
    let end = tokio::time::Instant::now() + Duration::from_secs(20);
    while status.borrow().running_jobs > 0 {
        assert!(tokio::time::Instant::now() < end, "the worker still runs the cancelled job");
        let _ = tokio::time::timeout(Duration::from_millis(200), status.changed()).await;
    }
    let after = k.c.job(&job.id).unwrap();
    assert_eq!(after.state, JobState::Cancelled, "{after:?}");
    assert!(k.c.device("laptop").unwrap().running_jobs.is_empty());
}

// 8c. Two cancels at once.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn two_concurrent_cancels_end_in_one_cancelled_state() {
    let mut k = cluster(30_000).await;
    let cfg = k.device("laptop", 4000);
    let _w = k.start(cfg).await;
    let id = Arc::new(Mutex::new(None));
    let seen = record(&k, id.clone());
    let job = k.c.submit(stress(1, 60, 100)).unwrap();
    *id.lock().unwrap() = Some(job.id.clone());
    k.state(&job.id, JobState::Running, 10).await;

    let (c1, c2, i1, i2) = (k.c.clone(), k.c.clone(), job.id.clone(), job.id.clone());
    let (a, b) = tokio::join!(
        tokio::task::spawn_blocking(move || c1.cancel(&i1)),
        tokio::task::spawn_blocking(move || c2.cancel(&i2)),
    );
    assert!(a.unwrap().is_ok() && b.unwrap().is_ok());
    // Plus one over HTTP for good measure.
    let r = http(&k.url, "POST", &format!("/api/jobs/{}/cancel", job.id), Some(TOKEN), None).await;
    assert!(r.status == 200, "{} {}", r.status, r.body);

    let done = k.finished(&job.id, 20).await;
    assert_eq!(done.state, JobState::Cancelled, "{done:?}");
    tokio::time::sleep(Duration::from_millis(500)).await;
    assert_eq!(terminal_events(&seen), 1, "cancelled more than once");
    let again = k.c.cancel(&job.id).unwrap();
    assert_eq!(again.state, JobState::Cancelled);
    assert!(k.c.cancel("nope").is_err());
}

// 9. A job that can never fit must not hold up the ones behind it.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn an_unplaceable_job_does_not_block_the_queue() {
    let mut k = cluster(30_000).await;
    let cfg = k.device("small", 1000);
    let _w = k.start(cfg).await;

    let huge = k.c.submit(stress(1, 1, 1_000_000)).unwrap();
    // Also one that fits in total but not right now, ahead of the small ones.
    let mut jobs = vec![];
    for _ in 0..3 {
        jobs.push(k.c.submit(stress(1, 1, 100)).unwrap());
    }
    for j in &jobs {
        assert_eq!(k.finished(&j.id, 30).await.state, JobState::Succeeded);
    }
    let h = k.c.job(&huge.id).unwrap();
    assert_eq!(h.state, JobState::Queued);
    assert!(h.pending_reason.as_deref().unwrap_or("").contains("largest device"), "{h:?}");
    k.c.cancel(&huge.id).unwrap();
    assert_eq!(k.c.job(&huge.id).unwrap().state, JobState::Cancelled);
    let _ = JobSpec::new(JobKind::Shell { script: "x".into() });
}

fn restart_cfg(dir: &std::path::Path, grace_ms: i64) -> mito_coordinator::Config {
    let mut c = config(grace_ms);
    c.db_path = Some(dir.join("mito.db"));
    c
}

fn temp_dir(tag: &str) -> std::path::PathBuf {
    let d = std::env::temp_dir().join(format!("mito-chaos-db-{}-{tag}", mito_proto::new_id()));
    std::fs::create_dir_all(&d).unwrap();
    d
}

// 4. The coordinator crashes mid-job and comes back on the same port and file.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn coordinator_restart_orphans_then_reattaches_the_running_job() {
    let db_dir = temp_dir("restart");
    let first = CoordProc::start(restart_cfg(&db_dir, 30_000), 0).await;
    let mut dirs = vec![db_dir.clone()];
    let cfg = device_cfg(&first.url, &mut dirs, "laptop", 4000);
    let _w = mito_worker::spawn(cfg);
    let c1 = first.c.clone();
    wait("worker online", 15, || c1.device("laptop").is_some_and(|d| d.online)).await;

    let job = first.c.submit(ticker(9, 100)).unwrap();
    wait("running", 15, || c1.job(&job.id).is_some_and(|j| j.state == JobState::Running)).await;
    wait("first ticks", 15, || tick_numbers(&c1.logs(&job.id, None, 10_000).unwrap()).len() >= 5).await;
    drop(c1);
    let port = first.port;
    first.kill().await;
    tokio::time::sleep(Duration::from_millis(800)).await;

    let second = CoordProc::start(restart_cfg(&db_dir, 30_000), port).await;
    let c2 = second.c.clone();
    let mut rx = c2.subscribe();
    let seen = Arc::new(Mutex::new(Vec::new()));
    let out = seen.clone();
    tokio::spawn(async move {
        while let Ok(ev) = rx.recv().await {
            if let Event::Job { job } = ev {
                out.lock().unwrap().push(*job);
            }
        }
    });
    // Right after the restart the job is known, but nobody vouches for it yet.
    let j = c2.job(&job.id).expect("job survived the restart");
    assert!(matches!(j.state, JobState::Orphaned | JobState::Running), "{j:?}");
    assert_eq!(j.attempt, 1);

    wait("job finished", 40, || c2.job(&job.id).is_some_and(|j| j.state.is_terminal())).await;
    let done = c2.job(&job.id).unwrap();
    assert_eq!(done.state, JobState::Succeeded, "{done:?}");
    assert_eq!(done.attempt, 1, "the restart must not cost the job a retry");
    assert_eq!(done.device_id.as_deref(), Some("dev-laptop"));
    assert_eq!(c2.jobs(None, 100).len(), 1, "a duplicate job appeared");
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert_eq!(seen.lock().unwrap().iter().filter(|j| j.state.is_terminal()).count(), 1);
    let chunks = c2.logs(&job.id, None, 100_000).unwrap();
    assert_seq_contiguous(&chunks);
    assert_ticks_exact(&chunks);
    second.kill().await;
    for d in dirs {
        let _ = std::fs::remove_dir_all(d);
    }
}

// 4b. A job's stored log stays within the cap even across a restart.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]

async fn log_cap_survives_a_coordinator_restart() {
    let db_dir = temp_dir("logcap");
    let cap = 300usize;
    let cfg_of = |dir: &std::path::Path| {
        let mut c = restart_cfg(dir, 30_000);
        c.log_cap_bytes = cap;
        c
    };
    let first = CoordProc::start(cfg_of(&db_dir), 0).await;
    let mut dirs = vec![db_dir.clone()];
    let cfg = device_cfg(&first.url, &mut dirs, "laptop", 4000);
    let _w = mito_worker::spawn(cfg);
    let c1 = first.c.clone();
    wait("worker online", 15, || c1.device("laptop").is_some_and(|d| d.online)).await;
    let job = first.c.submit(ticker(10, 50)).unwrap();
    // 60+ ticks is far more than 300 bytes: the cap has been hit.
    wait("past the cap", 20, || {
        c1.job(&job.id).is_some_and(|j| j.state == JobState::Running)
            && c1.logs(&job.id, None, 10_000).unwrap().iter().map(|c| c.data.len()).sum::<usize>() >= cap - 40
    })
    .await;
    tokio::time::sleep(Duration::from_millis(1500)).await;
    let before: usize = c1.logs(&job.id, None, 10_000).unwrap().iter().map(|c| c.data.len()).sum();
    drop(c1);
    let port = first.port;
    first.kill().await;
    tokio::time::sleep(Duration::from_millis(500)).await;

    let second = CoordProc::start(cfg_of(&db_dir), port).await;
    let c2 = second.c.clone();
    wait("job finished", 40, || c2.job(&job.id).is_some_and(|j| j.state.is_terminal())).await;
    let after: usize = c2.logs(&job.id, None, 10_000).unwrap().iter().map(|c| c.data.len()).sum();
    assert!(before <= cap + 64, "cap broken before the restart: {before}");
    assert!(after <= cap + 64, "log cap {cap} B was reset by the restart: {before} B -> {after} B stored");
    second.kill().await;
    for d in dirs {
        let _ = std::fs::remove_dir_all(d);
    }
}
