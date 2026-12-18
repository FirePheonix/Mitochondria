//! Changing a device's sharing limits from another device, and watching what
//! each job uses.

mod common;

use std::time::Duration;

use common::*;
use mito_proto::JobState;
use mito_worker::Control;

async fn put_share(k: &Cluster, device: &str, body: &str) -> Resp {
    http(&k.url, "PUT", &format!("/api/devices/{device}/share"), Some(TOKEN), Some(body.as_bytes())).await
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_share_change_from_the_api_reaches_the_worker_and_survives_a_restart() {
    let mut k = cluster(30_000).await;
    let cfg = k.device("big", 4000);
    let w = k.start(cfg.clone()).await;
    let c = k.c.clone();
    assert_eq!(c.device("big").unwrap().resources.share.mem_mb, None);

    let r = put_share(&k, "big", r#"{"mem_mb":1000}"#).await;
    assert_eq!(r.status, 200, "{}", r.body);
    wait("the new limit", 10, || c.device("big").is_some_and(|d| d.resources.share.mem_mb == Some(1000))).await;
    assert_eq!(c.device("big").unwrap().schedulable_mb, 1000);

    // Stop the worker and start it again with the same state directory.
    w.ctl.send(Control::Shutdown).unwrap();
    let _ = w.task.await;
    wait("offline", 10, || c.device("big").is_some_and(|d| !d.online)).await;
    let _w2 = k.start(cfg).await;
    wait("limit kept", 10, || c.device("big").is_some_and(|d| d.resources.share.mem_mb == Some(1000))).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn lowering_the_limit_never_kills_running_jobs() {
    let mut k = cluster(30_000).await;
    let cfg = k.device("box", 4000);
    let _w = k.start(cfg).await;
    let c = k.c.clone();

    let job = k.c.submit(stress(300, 8, 300)).unwrap();
    k.state(&job.id, JobState::Running, 15).await;
    // Per-job memory shows up while it runs.
    wait("the job's memory", 15, || c.job(&job.id).is_some_and(|j| j.mem_now_mb.is_some_and(|m| m >= 250))).await;
    assert!(c.device("box").unwrap().resources.mito_mem_mb > 0);

    let r = put_share(&k, "box", r#"{"mem_mb":256}"#).await;
    assert_eq!(r.status, 200, "{}", r.body);
    wait("the lower limit", 10, || c.device("box").is_some_and(|d| d.resources.share.mem_mb == Some(256))).await;

    // New work waits, and says why.
    let next = k.c.submit(stress(1, 1, 100)).unwrap();
    tokio::time::sleep(Duration::from_millis(1500)).await;
    let waiting = c.job(&next.id).unwrap();
    assert_eq!(waiting.state, JobState::Queued, "{waiting:?}");
    assert!(waiting.pending_reason.as_deref().unwrap_or("").contains("limit"), "{waiting:?}");

    // The running job is left alone to finish.
    assert_eq!(k.finished(&job.id, 30).await.state, JobState::Succeeded);
    assert_eq!(c.job(&job.id).unwrap().mem_now_mb, None);
    assert_eq!(k.finished(&next.id, 30).await.state, JobState::Succeeded);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_device_that_refuses_remote_changes_returns_409() {
    let mut k = cluster(30_000).await;
    let mut cfg = k.device("locked", 4000);
    cfg.remote_share = false;
    let _w = k.start(cfg).await;
    assert!(!k.c.device("locked").unwrap().info.remote_share);
    let r = put_share(&k, "locked", r#"{"mem_mb":1000}"#).await;
    assert_eq!(r.status, 409, "{}", r.body);
    assert!(r.body.contains("doesn't allow changes from other devices"));

    let open = k.device("open", 4000);
    let _w2 = k.start(open).await;
    assert_eq!(put_share(&k, "open", r#"{"mem_mb":100}"#).await.status, 400);
    assert_eq!(put_share(&k, "open", r#"{"mem_mb":99999}"#).await.status, 400);
    assert_eq!(put_share(&k, "nobody", r#"{"mem_mb":1000}"#).await.status, 404);
}
