//! Hostile and sloppy peers: duplicate and out-of-order protocol messages,
//! superseded connections, absurd telemetry and malformed HTTP input.

mod common;

use std::time::Duration;

use common::*;
use serde_json::json;
use weft_proto::{Battery, CoordMsg, ExitReason, JobSpec, JobState, Resources, Role, Share, WorkerMsg};

fn pinned(device: &str) -> JobSpec {
    let mut s = JobSpec::shell("echo chaos");
    s.placement.device = Some(device.into());
    s
}

async fn healthy(k: &Cluster) {
    let r = http(&k.url, "GET", "/api/health", None, None).await;
    assert_eq!(r.status, 200, "coordinator health failed: {} {}", r.status, r.body);
    for path in ["/api/cluster", "/api/devices", "/api/jobs"] {
        let r = http(&k.url, "GET", path, Some(TOKEN), None).await;
        assert_eq!(r.status, 200, "{path} -> {} {}", r.status, r.body);
    }
}

// 5. Duplicate, repeated, late and foreign messages.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn duplicate_and_out_of_order_messages_leave_state_consistent() {
    let k = cluster(30_000).await;
    let mut dev = RawDev::join(&k.url, TOKEN, "dev-raw", 4000, vec![]).await.unwrap();
    let mut other = RawDev::join(&k.url, TOKEN, "dev-other", 4000, vec![]).await.unwrap();

    let job = k.c.submit(pinned("dev-raw")).unwrap();
    let guard = k.c.submit(pinned("dev-raw")).unwrap();
    let mut started = vec![];
    while started.len() < 2 {
        started.push(dev.next_start(10_000).await.expect("StartJob").0);
    }
    assert!(started.contains(&job.id) && started.contains(&guard.id));

    // Output with repeated and backwards sequence numbers, before JobStarted.
    for seq in [5, 5, 0, 99, 3] {
        dev.send(&WorkerMsg::JobOutput { job_id: job.id.clone(), chunk: chunk(seq, "line\n") }).await;
    }
    dev.send(&WorkerMsg::JobStarted { job_id: job.id.clone(), pid: Some(1) }).await;
    dev.send(&WorkerMsg::JobStarted { job_id: job.id.clone(), pid: Some(2) }).await;
    dev.send(&WorkerMsg::JobStarted { job_id: guard.id.clone(), pid: Some(3) }).await;
    k.state(&job.id, JobState::Running, 10).await;

    // Another device and unknown ids cannot touch it.
    for m in [
        WorkerMsg::JobExited { job_id: guard.id.clone(), outcome: exited(ExitReason::Exited, Some(1)) },
        WorkerMsg::JobPaused { job_id: guard.id.clone(), paused: true },
        WorkerMsg::JobRejected { job_id: guard.id.clone(), reason: "mine now".into() },
        WorkerMsg::JobOutput { job_id: guard.id.clone(), chunk: chunk(0, "forged\n") },
        WorkerMsg::JobStarted { job_id: "no-such-job".into(), pid: None },
        WorkerMsg::JobExited { job_id: "no-such-job".into(), outcome: exited(ExitReason::Exited, Some(0)) },
    ] {
        other.send(&m).await;
    }
    // A hello claiming jobs it does not own is told to drop them.
    let mut liar = RawDev::join(&k.url, TOKEN, "dev-liar", 4000, vec![guard.id.clone(), "ghost".into(), "ghost".into()])
        .await
        .unwrap();
    let mut dropped = vec![];
    while let Some(m) = liar.recv(1_500).await {
        if let CoordMsg::DropJob { job_id } = m {
            dropped.push(job_id);
        }
    }
    assert!(dropped.contains(&guard.id) && dropped.contains(&"ghost".to_string()), "{dropped:?}");

    // The real owner finishes the job - twice, then contradicts itself.
    let ok = exited(ExitReason::Exited, Some(0));
    dev.send(&WorkerMsg::JobExited { job_id: job.id.clone(), outcome: ok.clone() }).await;
    dev.send(&WorkerMsg::JobExited { job_id: job.id.clone(), outcome: ok }).await;
    dev.send(&WorkerMsg::JobStarted { job_id: job.id.clone(), pid: Some(9) }).await;
    dev.send(&WorkerMsg::JobExited { job_id: job.id.clone(), outcome: exited(ExitReason::Exited, Some(7)) }).await;
    dev.send(&WorkerMsg::JobOutput { job_id: job.id.clone(), chunk: chunk(1, "after exit\n") }).await;
    dev.send(&WorkerMsg::JobPaused { job_id: job.id.clone(), paused: true }).await;
    // A barrier: once this telemetry is visible everything before it was handled.
    dev.send(&WorkerMsg::Telemetry { resources: raw_resources(4000), running_jobs: vec![guard.id.clone()] }).await;
    k.finished(&job.id, 10).await;
    tokio::time::sleep(Duration::from_millis(400)).await;

    let done = k.c.job(&job.id).unwrap();
    assert_eq!(done.state, JobState::Succeeded, "{done:?}");
    assert_eq!(done.exit_code, Some(0));
    let logs = k.chunks(&job.id);
    assert_seq_contiguous(&logs);
    assert!(!logs.iter().any(|c| c.data.contains("after exit")), "output accepted after exit");
    let g = k.c.job(&guard.id).unwrap();
    assert_eq!(g.state, JobState::Running, "another device changed this job: {g:?}");
    assert_eq!(g.device_id.as_deref(), Some("dev-raw"));
    assert!(k.chunks(&guard.id).iter().all(|c| !c.data.contains("forged")), "a foreign device wrote output");
    healthy(&k).await;
}

// 5b. Junk frames and absurd telemetry from a single device.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn garbage_frames_and_absurd_telemetry_do_not_hurt_the_coordinator() {
    let k = cluster(30_000).await;
    let mut dev = RawDev::join(&k.url, TOKEN, "dev-raw", 4000, vec![]).await.unwrap();

    for junk in [
        "".to_string(),
        "not json".into(),
        "{}".into(),
        r#"{"type":"nope"}"#.into(),
        r#"{"type":"telemetry","resources":{"cpu_usage":NaN},"running_jobs":[]}"#.into(),
        r#"{"type":"job_exited","job_id":5}"#.into(),
        "[".repeat(100_000),
        "x".repeat(2 << 20),
    ] {
        dev.send_raw(&junk).await;
    }
    let weird = [
        Resources { cpu_cores: u32::MAX, cpu_usage: -5.0, mem_total_mb: u64::MAX, mem_available_mb: u64::MAX, ..raw_resources(1) },
        Resources { cpu_cores: 0, cpu_usage: 1e30, mem_total_mb: 10, mem_available_mb: 1_000_000, ..raw_resources(1) },
        Resources {
            battery: Some(Battery { percent: 1e30, charging: true }),
            share: Share { mem_mb: Some(0), cpus: Some(-3.0), disk_mb: Some(u64::MAX), disk_used_mb: u64::MAX },
            disk_total_mb: u64::MAX,
            disk_available_mb: u64::MAX,
            ..raw_resources(4000)
        },
        Resources { battery: Some(Battery { percent: -50.0, charging: false }), accepting: false, ..raw_resources(0) },
    ];
    for r in weird {
        dev.send(&WorkerMsg::Telemetry { resources: r, running_jobs: vec!["x".into(); 1000] }).await;
        // Work gets submitted and listed while the numbers are absurd.
        let j = k.c.submit(pinned("dev-raw")).unwrap();
        tokio::time::sleep(Duration::from_millis(150)).await;
        k.c.cancel(&j.id).unwrap();
        healthy(&k).await;
    }
    // The connection survived all of it and still works.
    dev.send(&WorkerMsg::Telemetry { resources: raw_resources(4000), running_jobs: vec![] }).await;
    let job = k.c.submit(pinned("dev-raw")).unwrap();
    // (StartJobs for the jobs cancelled above may still be queued ahead of it.)
    let mut got = false;
    while let Some((id, _)) = dev.next_start(10_000).await {
        if id == job.id {
            got = true;
            break;
        }
    }
    assert!(got, "device no longer gets work after the junk");
    assert!(k.c.device("dev-raw").unwrap().online);
}

// 5c. Two devices reporting huge numbers must not break the cluster summary.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore = "bug: state.rs Coordinator::summary adds devices' mem/cpu totals with unchecked +=, which overflows (panic in debug builds, silent wrap in release) when two devices report huge values"]
async fn cluster_summary_survives_huge_reported_totals() {
    let k = cluster(30_000).await;
    let huge = Resources { cpu_cores: u32::MAX, mem_total_mb: u64::MAX, mem_available_mb: u64::MAX, ..raw_resources(1) };
    let mut a = RawDev::join(&k.url, TOKEN, "dev-a", 4000, vec![]).await.unwrap();
    let mut b = RawDev::join(&k.url, TOKEN, "dev-b", 4000, vec![]).await.unwrap();
    for d in [&mut a, &mut b] {
        d.send(&WorkerMsg::Telemetry { resources: huge.clone(), running_jobs: vec![] }).await;
    }
    let c = k.c.clone();
    wait("huge telemetry applied", 5, || c.device("dev-b").is_some_and(|d| d.resources.mem_total_mb == u64::MAX)).await;
    let r = http(&k.url, "GET", "/api/cluster", Some(TOKEN), None).await;
    assert_eq!(r.status, 200, "/api/cluster failed: status {} body {}", r.status, r.body);
}

// 5d. A cancelled job must not come back because its device rejected the start.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore = "bug: state.rs worker_message(JobRejected) re-queues a job whose cancel was already requested (cancel_requested stays true), so a cancelled job is placed and run again"]
async fn rejected_start_after_cancel_does_not_resurrect_the_job() {
    let k = cluster(30_000).await;
    let mut dev = RawDev::join(&k.url, TOKEN, "dev-raw", 4000, vec![]).await.unwrap();
    let job = k.c.submit(pinned("dev-raw")).unwrap();
    dev.next_start(10_000).await.expect("StartJob");
    k.c.cancel(&job.id).unwrap();
    dev.send(&WorkerMsg::JobRejected { job_id: job.id.clone(), reason: "at its job limit".into() }).await;
    tokio::time::sleep(Duration::from_millis(700)).await;
    let j = k.c.job(&job.id).unwrap();
    assert_eq!(j.state, JobState::Cancelled, "a cancelled job went back to the queue: {j:?}");
}

// 6. Two connections for one device id: the newest wins, the old one is mute.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_superseded_connection_is_ignored() {
    let k = cluster(30_000).await;
    let mut old = RawDev::join(&k.url, TOKEN, "dev-x", 4000, vec![]).await.unwrap();
    let job = k.c.submit(pinned("dev-x")).unwrap();
    old.next_start(10_000).await.expect("StartJob");

    // The same device comes back on a new socket and still has the job.
    let mut new = RawDev::join(&k.url, TOKEN, "dev-x", 4000, vec![job.id.clone()]).await.unwrap();
    k.state(&job.id, JobState::Running, 10).await;
    let mut refused = false;
    while let Some(m) = old.recv(2_000).await {
        refused |= matches!(m, CoordMsg::Refused { .. });
    }
    assert!(refused, "the old connection was never told it was superseded");

    // Whatever the old socket says now is noise.
    for m in [
        WorkerMsg::JobExited { job_id: job.id.clone(), outcome: exited(ExitReason::Exited, Some(1)) },
        WorkerMsg::JobOutput { job_id: job.id.clone(), chunk: chunk(0, "from the ghost\n") },
        WorkerMsg::Telemetry { resources: raw_resources(1), running_jobs: vec![] },
    ] {
        old.send(&m).await;
    }
    old.close().await;
    tokio::time::sleep(Duration::from_millis(500)).await;
    let d = k.c.device("dev-x").unwrap();
    assert!(d.online, "closing the stale socket took the device offline");
    assert_eq!(d.resources.mem_total_mb, 4000, "stale telemetry was applied");
    let j = k.c.job(&job.id).unwrap();
    assert_eq!(j.state, JobState::Running, "stale connection changed the job: {j:?}");
    assert!(k.chunks(&job.id).iter().all(|c| !c.data.contains("ghost")));

    new.send(&WorkerMsg::JobExited { job_id: job.id.clone(), outcome: exited(ExitReason::Exited, Some(0)) }).await;
    assert_eq!(k.finished(&job.id, 10).await.state, JobState::Succeeded);
}

// 6b. A storm of simultaneous claims leaves exactly one live connection.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn simultaneous_claims_on_one_device_id_leave_one_winner() {
    let k = cluster(30_000).await;
    let url = k.url.clone();
    let tasks: Vec<_> = (0..8)
        .map(|_| {
            let url = url.clone();
            tokio::spawn(async move { RawDev::join(&url, TOKEN, "dev-storm", 1000, vec![]).await })
        })
        .collect();
    let mut devs = vec![];
    for t in tasks {
        devs.push(t.await.unwrap().expect("hello accepted"));
    }
    let mut alive = 0;
    for d in &mut devs {
        let mut refused = false;
        while let Some(m) = d.recv(1_500).await {
            refused |= matches!(m, CoordMsg::Refused { .. });
        }
        if !refused {
            alive += 1;
        }
    }
    assert_eq!(alive, 1, "expected exactly one non-superseded connection");
    assert!(k.c.device("dev-storm").unwrap().online);
    assert_eq!(k.c.devices().len(), 1);

    // A refused newcomer must not kick the live device off.
    let (code, _) = k.c.new_pairing_code(Role::Client);
    let client_token = k.c.pair(&code, "just-a-client").unwrap().token;
    let denied = RawDev::join(&k.url, &client_token, "dev-storm", 1000, vec![]).await;
    assert!(denied.is_err());
    let denied = RawDev::join(&k.url, "wrong-token", "dev-storm", 1000, vec![]).await;
    assert!(denied.is_err());
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert!(k.c.device("dev-storm").unwrap().online, "a refused hello superseded the live connection");
}

// 10. Malformed HTTP input: 4xx, never 5xx, never a dead server.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn malformed_http_input_gets_4xx_not_5xx() {
    let k = cluster(30_000).await;
    let post = |body: Vec<u8>| {
        let url = k.url.clone();
        async move { http(&url, "POST", "/api/jobs", Some(TOKEN), Some(&body)).await }
    };
    let must_reject: Vec<(&str, Vec<u8>)> = vec![
        ("empty body", vec![]),
        ("not json", b"hello".to_vec()),
        ("null", b"null".to_vec()),
        ("array", b"[]".to_vec()),
        ("kind is a number", br#"{"kind":5}"#.to_vec()),
        ("missing kind", br#"{"name":"x"}"#.to_vec()),
        ("mem_mb is a string", br#"{"kind":{"type":"shell","script":"x"},"resources":{"mem_mb":"lots"}}"#.to_vec()),
        ("negative mem_mb", br#"{"kind":{"type":"shell","script":"x"},"resources":{"mem_mb":-1}}"#.to_vec()),
        ("fractional mem_mb", br#"{"kind":{"type":"shell","script":"x"},"resources":{"mem_mb":1.5}}"#.to_vec()),
        ("mem_mb overflows u64", br#"{"kind":{"type":"shell","script":"x"},"resources":{"mem_mb":1e30}}"#.to_vec()),
        ("mem_mb = 0", br#"{"kind":{"type":"shell","script":"x"},"resources":{"mem_mb":0}}"#.to_vec()),
        ("empty script", br#"{"kind":{"type":"shell","script":""}}"#.to_vec()),
        ("blank script", br#"{"kind":{"type":"shell","script":"  \n\t "}}"#.to_vec()),
        ("empty program", br#"{"kind":{"type":"command","program":"","args":[]}}"#.to_vec()),
        ("empty agent prompt", br#"{"kind":{"type":"agent","agent":"claude","prompt":""}}"#.to_vec()),
        ("docker without image", br#"{"kind":{"type":"shell","script":"x"},"backend":"docker"}"#.to_vec()),
        ("unknown backend", br#"{"kind":{"type":"shell","script":"x"},"backend":"quantum"}"#.to_vec()),
        ("args not strings", br#"{"kind":{"type":"command","program":"x","args":[1,2]}}"#.to_vec()),
        ("env not strings", br#"{"kind":{"type":"shell","script":"x"},"env":{"A":1}}"#.to_vec()),
        ("deeply nested", {
            let mut v = br#"{"kind":"#.to_vec();
            v.extend(std::iter::repeat_n(b'[', 200_000));
            v
        }),
        ("over the body limit", {
            let mut v = br#"{"kind":{"type":"shell","script":""#.to_vec();
            v.extend(std::iter::repeat_n(b'a', 10 << 20));
            v.extend(br#""}}"#);
            v
        }),
    ];
    for (what, body) in must_reject {
        let r = post(body).await;
        assert!((400..500).contains(&r.status), "{what}: expected 4xx, got {} {}", r.status, r.body.chars().take(200).collect::<String>());
    }

    // Odd but legal: accepted (or politely refused), and read back intact.
    let nasty_name = "\u{0}\u{1b}[31m \u{202e}evil \u{1F600} \n\t\"quote\" \\ ../../etc/passwd <script>";
    let legal: Vec<(&str, serde_json::Value)> = vec![
        ("unknown fields", json!({"kind":{"type":"shell","script":"echo"},"bogus":1,"resources":{"mem_mb":10,"surprise":true}})),
        ("control chars in the name", json!({"name": nasty_name, "kind":{"type":"shell","script":"echo"}})),
        ("unicode script", json!({"kind":{"type":"shell","script":"echo \u{1F600}\u{0}\u{7f}\r\n"}})),
        ("long name", json!({"name": "n".repeat(500_000), "kind":{"type":"shell","script":"echo"}})),
        ("long script", json!({"kind":{"type":"shell","script":"e".repeat(1_500_000)}})),
        ("huge numbers", json!({"kind":{"type":"shell","script":"echo"},"resources":{"mem_mb":u64::MAX,"disk_mb":u64::MAX},"max_retries":u32::MAX,"limits":{"timeout_secs":u64::MAX,"max_mem_mb":u64::MAX}})),
        ("odd placement", json!({"kind":{"type":"shell","script":"echo"},"placement":{"device":"\u{0}","tags":["", "\u{1F600}"]}})),
    ];
    for (what, body) in legal {
        let r = post(serde_json::to_vec(&body).unwrap()).await;
        assert!(r.status == 200 || (400..500).contains(&r.status), "{what}: got {} {}", r.status, r.body.chars().take(200).collect::<String>());
        if r.status == 200 {
            let id = r.json()["id"].as_str().unwrap().to_string();
            let back = http(&k.url, "GET", &format!("/api/jobs/{id}"), Some(TOKEN), None).await;
            assert_eq!(back.status, 200, "{what}");
            if what == "control chars in the name" {
                assert_eq!(back.json()["spec"]["name"].as_str(), Some(nasty_name), "name was mangled");
            }
        }
    }
    let listed = http(&k.url, "GET", "/api/jobs", Some(TOKEN), None).await;
    assert_eq!(listed.status, 200);

    // Query strings, paths and auth.
    let long_id = "a".repeat(100_000);
    let gets = [
        "/api/jobs?limit=abc".to_string(),
        "/api/jobs?limit=-1".into(),
        "/api/jobs?limit=99999999999999999999999".into(),
        "/api/jobs?state=bogus".into(),
        "/api/jobs?state=%00".into(),
        format!("/api/jobs/{long_id}"),
        "/api/jobs/%00".into(),
        "/api/jobs/%F0%9F%98%80".into(),
        "/api/jobs/..%2F..%2Fetc".into(),
        "/api/jobs/nope/logs?after=-1".into(),
        "/api/jobs/nope/logs?limit=abc".into(),
        "/api/devices/%00".into(),
        "/api/devices/nope".into(),
    ];
    for path in gets {
        let r = http(&k.url, "GET", &path, Some(TOKEN), None).await;
        assert!((400..500).contains(&r.status), "GET {}: expected 4xx, got {} {}", &path[..path.len().min(60)], r.status, r.body.chars().take(100).collect::<String>());
    }
    for (method, path, body) in [
        ("POST", "/api/jobs/nope/cancel", None),
        ("POST", "/api/jobs/nope/pause", None),
        ("POST", "/api/jobs/nope/resume", None),
        ("POST", "/api/pair", Some(&b"{}"[..])),
        ("POST", "/api/pair", Some(&br#"{"code":"000000"}"#[..])),
        ("POST", "/api/pair", Some(&b"garbage"[..])),
        ("POST", "/api/agents", Some(&br#"{"agent":"","prompt":""}"#[..])),
        ("POST", "/api/pair/code", Some(&br#"{"role":"root"}"#[..])),
        ("POST", "/api/devices/nope/drain", Some(&b"{{"[..])),
        ("DELETE", "/api/devices/nope", None),
    ] {
        let r = http(&k.url, method, path, Some(TOKEN), body).await;
        assert!((400..500).contains(&r.status), "{method} {path}: expected 4xx, got {} {}", r.status, r.body);
    }
    for token in [None, Some(""), Some("wrong"), Some("Bearer")] {
        let r = http(&k.url, "GET", "/api/jobs", token, None).await;
        assert_eq!(r.status, 401, "token {token:?}");
    }
    healthy(&k).await;
}

// 10b. A numeric `after` that does not fit i64 must not wrap to "from the start".
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore = "bug: db.rs Db::logs casts after_seq u64 -> i64 (`s as i64`), so after >= 2^63 wraps negative and the API returns the whole log instead of nothing"]
async fn logs_after_a_huge_sequence_number_returns_nothing() {
    let k = cluster(30_000).await;
    let mut dev = RawDev::join(&k.url, TOKEN, "dev-raw", 4000, vec![]).await.unwrap();
    let job = k.c.submit(pinned("dev-raw")).unwrap();
    dev.next_start(10_000).await.expect("StartJob");
    dev.send(&WorkerMsg::JobStarted { job_id: job.id.clone(), pid: None }).await;
    for i in 0..3 {
        dev.send(&WorkerMsg::JobOutput { job_id: job.id.clone(), chunk: chunk(i, "x\n") }).await;
    }
    let c = k.c.clone();
    let id = job.id.clone();
    wait("logs stored", 10, || c.logs(&id, None, 100).unwrap().len() == 3).await;
    for after in ["9223372036854775808", "18446744073709551615"] {
        let r = http(&k.url, "GET", &format!("/api/jobs/{}/logs?after={after}", job.id), Some(TOKEN), None).await;
        assert_eq!(r.status, 200);
        assert_eq!(r.json().as_array().map(|a| a.len()), Some(0), "after={after} returned {}", r.body);
    }
}

// 10c. Resource requests that make no sense are refused up front.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore = "bug: state.rs validate() accepts negative resources.cpu; scheduler then subtracts it from committed_cpu so a device can be oversubscribed without bound"]
async fn negative_cpu_requests_are_rejected() {
    let k = cluster(30_000).await;
    let body = br#"{"kind":{"type":"shell","script":"echo"},"resources":{"mem_mb":10,"cpu":-100}}"#;
    let r = http(&k.url, "POST", "/api/jobs", Some(TOKEN), Some(body)).await;
    assert!((400..500).contains(&r.status), "negative cpu accepted: {} {}", r.status, r.body);
}
