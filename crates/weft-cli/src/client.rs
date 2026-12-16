//! A small typed client for the coordinator API.

use std::path::PathBuf;
use std::time::Duration;

use anyhow::{Context, Result, bail};
use futures_util::StreamExt;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use weft_proto::{ClusterSummary, DeviceView, Event, Job, JobSpec, LogChunk};

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct Profile {
    pub url: String,
    pub token: String,
}

pub fn profile_path() -> PathBuf {
    let home = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")).map(PathBuf::from);
    home.unwrap_or_else(|| PathBuf::from(".")).join(".weft").join("cli.json")
}

impl Profile {
    /// Saved profile, overridden by WEFT_URL / WEFT_TOKEN.
    pub fn load() -> Result<Profile> {
        let mut p: Profile = std::fs::read_to_string(profile_path())
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();
        if let Ok(u) = std::env::var("WEFT_URL") {
            p.url = u;
        }
        if let Ok(t) = std::env::var("WEFT_TOKEN") {
            p.token = t;
        }
        if p.url.is_empty() {
            p.url = format!("http://localhost:{}", weft_proto::DEFAULT_PORT);
        }
        if p.token.is_empty() {
            bail!("not logged in: run `weft login --url http://<coordinator>:7070 --token <token>` or `weft pair`");
        }
        Ok(p)
    }

    pub fn save(&self) -> Result<()> {
        let path = profile_path();
        std::fs::create_dir_all(path.parent().unwrap())?;
        std::fs::write(&path, serde_json::to_string_pretty(self)?)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600))?;
        }
        Ok(())
    }
}

pub fn normalize_url(url: &str) -> String {
    let u = url.trim().trim_end_matches('/');
    let u = if u.starts_with("http://") || u.starts_with("https://") { u.to_string() } else { format!("http://{u}") };
    let host = u.split("://").nth(1).unwrap_or("");
    if host.contains(':') { u } else { format!("{u}:{}", weft_proto::DEFAULT_PORT) }
}

#[derive(Clone)]
pub struct Client {
    http: reqwest::Client,
    pub base: String,
    token: String,
}

impl Client {
    pub fn new(p: &Profile) -> Client {
        Client {
            http: reqwest::Client::builder().timeout(Duration::from_secs(30)).build().expect("http client"),
            base: normalize_url(&p.url),
            token: p.token.clone(),
        }
    }

    async fn read<T: DeserializeOwned>(resp: reqwest::Response) -> Result<T> {
        let status = resp.status();
        let body = resp.text().await?;
        if !status.is_success() {
            let msg = serde_json::from_str::<serde_json::Value>(&body)
                .ok()
                .and_then(|v| v.get("error").and_then(|e| e.as_str()).map(str::to_string))
                .unwrap_or(body);
            bail!("{status}: {msg}");
        }
        serde_json::from_str(&body).with_context(|| format!("unexpected response: {body}"))
    }

    pub async fn get<T: DeserializeOwned>(&self, path: &str) -> Result<T> {
        let r = self.http.get(format!("{}{path}", self.base)).bearer_auth(&self.token).send().await.with_context(|| format!("cannot reach {}", self.base))?;
        Self::read(r).await
    }

    pub async fn delete<T: DeserializeOwned>(&self, path: &str) -> Result<T> {
        let r = self.http.delete(format!("{}{path}", self.base)).bearer_auth(&self.token).send().await.with_context(|| format!("cannot reach {}", self.base))?;
        Self::read(r).await
    }

    pub async fn post<T: DeserializeOwned>(&self, path: &str, body: &impl Serialize) -> Result<T> {
        let r = self
            .http
            .post(format!("{}{path}", self.base))
            .bearer_auth(&self.token)
            .json(body)
            .send()
            .await
            .with_context(|| format!("cannot reach {}", self.base))?;
        Self::read(r).await
    }

    pub async fn put<T: DeserializeOwned>(&self, path: &str, body: &impl Serialize) -> Result<T> {
        let r = self
            .http
            .put(format!("{}{path}", self.base))
            .bearer_auth(&self.token)
            .json(body)
            .send()
            .await
            .with_context(|| format!("cannot reach {}", self.base))?;
        Self::read(r).await
    }

    pub async fn summary(&self) -> Result<ClusterSummary> {
        self.get("/api/cluster").await
    }

    pub async fn devices(&self) -> Result<Vec<DeviceView>> {
        self.get("/api/devices").await
    }

    pub async fn jobs(&self, state: Option<&str>, limit: usize) -> Result<Vec<Job>> {
        let q = state.map(|s| format!("&state={s}")).unwrap_or_default();
        self.get(&format!("/api/jobs?limit={limit}{q}")).await
    }

    pub async fn job(&self, id: &str) -> Result<Job> {
        self.get(&format!("/api/jobs/{id}")).await
    }

    pub async fn submit(&self, spec: &JobSpec) -> Result<Job> {
        self.post("/api/jobs", spec).await
    }

    pub async fn cancel(&self, id: &str) -> Result<Job> {
        self.post(&format!("/api/jobs/{id}/cancel"), &serde_json::json!({})).await
    }

    /// Freeze (`paused`) or resume a running job.
    pub async fn set_paused(&self, id: &str, paused: bool) -> Result<Job> {
        let verb = if paused { "pause" } else { "resume" };
        self.post(&format!("/api/jobs/{id}/{verb}"), &serde_json::json!({})).await
    }

    pub async fn logs(&self, id: &str, after: Option<u64>) -> Result<Vec<LogChunk>> {
        let q = after.map(|a| format!("?after={a}")).unwrap_or_default();
        self.get(&format!("/api/jobs/{id}/logs{q}")).await
    }

    /// Everything the job printed so far, as one string.
    pub async fn output(&self, id: &str) -> Result<String> {
        let mut out = String::new();
        let mut after = None;
        loop {
            let page = self.logs(id, after).await?;
            if page.is_empty() {
                break;
            }
            after = page.last().map(|c| c.seq);
            for c in page {
                out.push_str(&c.data);
            }
        }
        Ok(out)
    }

    /// Stream a job's output to `on_chunk` until it finishes; returns the final job.
    pub async fn follow(&self, id: &str, mut on_chunk: impl FnMut(&LogChunk)) -> Result<Job> {
        let ws_url = format!("{}/api/events?job={id}&token={}", self.base.replacen("http", "ws", 1), self.token);
        let (mut ws, _) = tokio_tungstenite::connect_async(ws_url.as_str()).await.context("cannot open the event stream")?;
        // Subscribe first, then catch up, so nothing falls in between.
        let mut last: Option<u64> = None;
        for c in self.logs(id, None).await? {
            last = Some(c.seq);
            on_chunk(&c);
        }
        let job = self.job(id).await?;
        if job.state.is_terminal() {
            return self.drain_tail(id, last, on_chunk).await;
        }
        loop {
            let msg = tokio::time::timeout(Duration::from_secs(5), ws.next()).await;
            match msg {
                Ok(Some(Ok(tokio_tungstenite::tungstenite::Message::Text(t)))) => match serde_json::from_str::<Event>(&t) {
                    Ok(Event::Log { chunk, .. }) => {
                        if last.is_none_or(|l| chunk.seq > l) {
                            last = Some(chunk.seq);
                            on_chunk(&chunk);
                        }
                    }
                    Ok(Event::Job { job }) if job.state.is_terminal() => return self.drain_tail(id, last, on_chunk).await,
                    _ => {}
                },
                Ok(Some(Ok(_))) => {}
                Ok(None) | Ok(Some(Err(_))) => bail!("event stream closed"),
                Err(_) => {
                    // Quiet for a while: make sure we did not miss the end.
                    let job = self.job(id).await?;
                    if job.state.is_terminal() {
                        return self.drain_tail(id, last, on_chunk).await;
                    }
                }
            }
        }
    }

    async fn drain_tail(&self, id: &str, last: Option<u64>, mut on_chunk: impl FnMut(&LogChunk)) -> Result<Job> {
        for c in self.logs(id, last).await? {
            on_chunk(&c);
        }
        self.job(id).await
    }

    /// Wait up to `secs` for a job to finish; returns it either way.
    pub async fn wait(&self, id: &str, secs: u64) -> Result<Job> {
        let end = std::time::Instant::now() + Duration::from_secs(secs);
        loop {
            let job = self.job(id).await?;
            if job.state.is_terminal() || std::time::Instant::now() >= end {
                return Ok(job);
            }
            tokio::time::sleep(Duration::from_millis(500)).await;
        }
    }
}
