//! Surviving the main machine going away.
//!
//! The standby (a device with the app, chosen with `mito standby`) pulls a
//! copy of the coordinator's database every few seconds. When the main
//! machine stops answering, the standby serves its latest copy as the
//! coordinator, and workers and clients find it through their fallback
//! addresses. When the main machine is back, it takes the standby's copy
//! (which has everything that happened meanwhile), restarts from it, and
//! tells the standby to step down.

use std::time::Duration;

use anyhow::{Context, Result, bail};

/// How often the standby pulls a copy.
pub const PULL_EVERY: Duration = Duration::from_secs(5);
/// How long the main machine must be unreachable before the standby takes over.
pub const TAKE_OVER_AFTER: Duration = Duration::from_secs(20);
/// How often the main machine checks whether its standby took over.
pub const CHECK_EVERY: Duration = Duration::from_secs(10);

/// The timings above, as one value (tests shorten them).
#[derive(Clone, Copy, Debug)]
pub struct Timings {
    pub pull: Duration,
    pub take_over: Duration,
    pub check: Duration,
}

impl Default for Timings {
    fn default() -> Self {
        Timings { pull: PULL_EVERY, take_over: TAKE_OVER_AFTER, check: CHECK_EVERY }
    }
}

/// What a pull got.
#[derive(Debug, PartialEq)]
pub enum Pulled {
    /// A new copy, and its version.
    Copy(u64, Vec<u8>),
    /// Nothing changed since the version asked about.
    Unchanged,
    /// The token was refused: this device isn't the standby any more.
    Refused,
}

/// Pull a copy of the coordinator's database at `base` (`http://host:port`).
pub async fn pull(http: &reqwest::Client, base: &str, token: &str, since: Option<u64>, addr: Option<&str>) -> Result<Pulled> {
    let mut query = Vec::new();
    if let Some(v) = since {
        query.push(format!("since={v}"));
    }
    // host:port needs no escaping beyond what this leaves out.
    if let Some(a) = addr.filter(|a| a.chars().all(|c| c.is_ascii_alphanumeric() || ".:-[]".contains(c))) {
        query.push(format!("addr={a}"));
    }
    let url = if query.is_empty() { format!("{base}/api/replica") } else { format!("{base}/api/replica?{}", query.join("&")) };
    let resp = http
        .get(url)
        .bearer_auth(token)
        .timeout(Duration::from_secs(60))
        .send()
        .await
        .with_context(|| format!("could not reach {base}"))?;
    match resp.status().as_u16() {
        304 => Ok(Pulled::Unchanged),
        401 | 403 => Ok(Pulled::Refused),
        200 => {
            let version = resp
                .headers()
                .get("x-mito-version")
                .and_then(|v| v.to_str().ok())
                .and_then(|v| v.parse().ok())
                .context("the copy came without its version")?;
            Ok(Pulled::Copy(version, resp.bytes().await?.to_vec()))
        }
        s => bail!("{base} answered {s} to a copy request"),
    }
}

/// Listen on `port` on every interface, retrying for a moment while a
/// listener that just stopped lets go of it.
async fn bind(port: u16) -> Result<tokio::net::TcpListener> {
    let mut last = None;
    for _ in 0..25 {
        match tokio::net::TcpListener::bind(("0.0.0.0", port)).await {
            Ok(l) => return Ok(l),
            Err(e) => last = Some(e),
        }
        tokio::time::sleep(Duration::from_millis(200)).await;
    }
    Err(last.map(anyhow::Error::from).unwrap_or_else(|| anyhow::anyhow!("port {port} is busy"))).with_context(|| format!("could not listen on port {port}"))
}

/// Serve the copy at `db` as the coordinator until the main machine takes it
/// back (or `stop`).
async fn serve_copy(db: &std::path::Path, port: u16, stop: &tokio::sync::watch::Receiver<bool>, t: Timings) -> Result<()> {
    let config = mito_coordinator::Config { db_path: Some(db.to_path_buf()), serving_as_standby: true, ..Default::default() };
    let c = mito_coordinator::Coordinator::new(config)?;
    let listener = bind(port).await?;
    tracing::warn!(port, "the main machine has been away for {}s: this standby is serving as the coordinator", t.take_over.as_secs());
    let watch = c.clone();
    let mut stop = stop.clone();
    mito_coordinator::serve_until(c, listener, async move {
        tokio::select! {
            _ = watch.stepped_down() => {}
            _ = stop.wait_for(|s| *s) => {}
        }
    })
    .await
}

/// The standby's side, for as long as the app runs in join mode. While the
/// embedded worker holds a standby token (`status.standby`), pull a copy of
/// `main`'s database into `dir` every [`PULL_EVERY`]; once `main` has been
/// unreachable for [`TAKE_OVER_AFTER`], serve the latest copy on `port`
/// until the main machine takes it back. `addr` is where the standby tells
/// the main machine it would serve (`host:port`).
pub async fn run_standby(
    http: reqwest::Client,
    main: String,
    status: tokio::sync::watch::Receiver<mito_worker::Status>,
    dir: std::path::PathBuf,
    port: u16,
    addr: String,
    stop: tokio::sync::watch::Receiver<bool>,
    t: Timings,
) {
    let db = dir.join("mito.db");
    let mut since = None;
    let mut last_ok = std::time::Instant::now();
    loop {
        if *stop.borrow() {
            return;
        }
        let token = status.borrow().standby.as_ref().map(|g| g.0.clone());
        if let Some(token) = token {
            match pull(&http, &main, &token, since, Some(&addr)).await {
                Ok(Pulled::Copy(version, bytes)) => match mito_coordinator::db::adopt_copy(&db, &bytes) {
                    Ok(()) => {
                        since = Some(version);
                        last_ok = std::time::Instant::now();
                    }
                    Err(e) => tracing::warn!(error = %e, "could not keep the copy of the coordinator"),
                },
                Ok(Pulled::Unchanged) => last_ok = std::time::Instant::now(),
                // No longer the standby; the worker hears so shortly.
                Ok(Pulled::Refused) => {
                    since = None;
                    last_ok = std::time::Instant::now();
                }
                Err(e) => {
                    tracing::debug!(error = %e, "the main machine didn't answer");
                    if last_ok.elapsed() >= t.take_over && db.exists() {
                        if let Err(e) = serve_copy(&db, port, &stop, t).await {
                            tracing::warn!(error = %e, "could not take over as the coordinator");
                        } else {
                            tracing::info!("handed the coordinator back to the main machine");
                        }
                        // The main machine is back (or the app stops): a fresh copy next.
                        since = None;
                        last_ok = std::time::Instant::now();
                        continue;
                    }
                }
            }
        } else {
            since = None;
            last_ok = std::time::Instant::now();
        }
        let mut stop = stop.clone();
        tokio::select! {
            _ = tokio::time::sleep(t.pull) => {}
            _ = stop.wait_for(|s| *s) => return,
        }
    }
}

/// Whether a standby that took over has the network's real state: work moved
/// there (more devices, or jobs this machine hasn't seen). If not, it was the
/// standby that was cut off, and its copy is older than ours.
pub fn worth_taking(ours: &mito_proto::ClusterSummary, theirs: &mito_proto::ClusterSummary) -> bool {
    let total = |s: &mito_proto::ClusterSummary| s.jobs_queued + s.jobs_running + s.jobs_finished;
    theirs.devices_online > ours.devices_online || total(theirs) > total(ours) || theirs.jobs_finished > ours.jobs_finished
}

/// Wait until a standby has taken over with work worth taking back; return
/// its address and copy. A standby serving with nothing worth taking is
/// told to step down on the spot.
async fn standby_took_over(c: &mito_coordinator::Coordinator, http: &reqwest::Client, t: Timings) -> (String, Vec<u8>) {
    loop {
        tokio::time::sleep(t.check).await;
        // Our admin token is in the copy too, so it works there.
        let token = c.admin_token().to_string();
        for addr in c.fallbacks() {
            let base = format!("http://{addr}");
            let theirs: mito_proto::ClusterSummary = match http.get(format!("{base}/api/cluster")).bearer_auth(&token).timeout(Duration::from_secs(5)).send().await {
                Ok(r) if r.status().is_success() => match r.json().await {
                    Ok(s) => s,
                    Err(_) => continue,
                },
                _ => continue,
            };
            if !theirs.serving_as_standby {
                continue;
            }
            if !worth_taking(&c.summary(), &theirs) {
                tracing::info!(%addr, "the standby took over while this machine was here; telling it to step down");
                let _ = http.post(format!("{base}/api/stepdown")).bearer_auth(&token).timeout(Duration::from_secs(5)).send().await;
                continue;
            }
            match pull(http, &base, &token, None, None).await {
                Ok(Pulled::Copy(_, bytes)) => return (addr, bytes),
                Ok(other) => tracing::warn!(%addr, ?other, "the standby took over but didn't hand over its copy"),
                Err(e) => tracing::warn!(%addr, error = %e, "could not get the standby's copy"),
            }
        }
    }
}

/// The main machine's coordinator, served until `stop`. When this machine
/// comes back (from sleep, a crash, a lost network) to find its standby took
/// over, it takes the standby's copy, restarts from it, and tells the
/// standby to step down; workers come home as their connections drop.
pub async fn run_host(
    c: std::sync::Arc<mito_coordinator::Coordinator>,
    config: mito_coordinator::Config,
    listener: tokio::net::TcpListener,
    mut stop: tokio::sync::oneshot::Receiver<()>,
    http: reqwest::Client,
    t: Timings,
) {
    let port = listener.local_addr().map(|a| a.port()).unwrap_or(mito_proto::DEFAULT_PORT);
    let mut listener = Some(listener);
    let mut c = c;
    loop {
        let l = match listener.take() {
            Some(l) => l,
            None => match bind(port).await {
                Ok(l) => l,
                Err(e) => {
                    tracing::warn!(error = %e, "could not serve again after taking the standby's copy");
                    return;
                }
            },
        };
        let (down_tx, down_rx) = tokio::sync::oneshot::channel::<()>();
        let server = tokio::spawn(mito_coordinator::serve_until(c.clone(), l, async {
            let _ = down_rx.await;
        }));
        let found = tokio::select! {
            _ = &mut stop => None,
            found = standby_took_over(&c, &http, t) => Some(found),
        };
        let _ = down_tx.send(());
        match server.await {
            Ok(Err(e)) => tracing::warn!(error = %e, "coordinator stopped"),
            Err(e) => tracing::warn!(error = %e, "coordinator task failed"),
            Ok(Ok(())) => {}
        }
        let Some((addr, copy)) = found else { return };
        let token = c.admin_token().to_string();
        // Nothing else holds the database open once the server has stopped.
        drop(c);
        if let Some(db) = &config.db_path {
            match mito_coordinator::db::adopt_copy(db, &copy) {
                Ok(()) => tracing::info!(%addr, "took the standby's copy back"),
                Err(e) => tracing::warn!(error = %e, "could not take the standby's copy; carrying on with ours"),
            }
        }
        c = match mito_coordinator::Coordinator::new(config.clone()) {
            Ok(c) => c,
            Err(e) => {
                tracing::warn!(error = %e, "could not restart the coordinator");
                return;
            }
        };
        let _ = http.post(format!("http://{addr}/api/stepdown")).bearer_auth(&token).timeout(Duration::from_secs(5)).send().await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use mito_proto::ClusterSummary;

    fn summary(devices: u32, queued: u32, finished: u32) -> ClusterSummary {
        ClusterSummary { devices_online: devices, jobs_queued: queued, jobs_finished: finished, ..Default::default() }
    }

    #[test]
    fn a_standby_copy_is_taken_only_if_work_moved_there() {
        // The laptop slept: the other devices went to the standby.
        assert!(worth_taking(&summary(1, 0, 4), &summary(3, 0, 4)));
        // Jobs ran or arrived there meanwhile.
        assert!(worth_taking(&summary(1, 0, 4), &summary(1, 0, 6)));
        assert!(worth_taking(&summary(1, 0, 4), &summary(1, 2, 4)));
        // The standby was the one cut off: ours is newer.
        assert!(!worth_taking(&summary(3, 1, 4), &summary(1, 0, 4)));
        assert!(!worth_taking(&summary(1, 0, 4), &summary(1, 0, 4)));
    }
}
