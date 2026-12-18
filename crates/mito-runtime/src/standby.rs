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
