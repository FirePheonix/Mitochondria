//! Weft worker: makes one device (laptop, desktop, phone) part of the network.
//!
//! It registers the device, streams telemetry, runs the jobs the coordinator
//! places on it in isolated workspaces, enforces their limits, and keeps
//! going through network drops: jobs keep running while the coordinator is
//! unreachable, their output and results wait in an outbox, and the worker
//! reconnects with backoff and re-attaches them.

pub mod exec;
pub mod net;
pub mod platform;
pub mod stress;
pub mod telemetry;

use std::collections::{HashMap, VecDeque};
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use anyhow::{Context, Result, bail};
use futures_util::{SinkExt, StreamExt};
use tokio::sync::{mpsc, oneshot, watch};
use tokio_tungstenite::tungstenite::Message;
use tracing::{info, warn};
use weft_proto::{AgentInfo, BackendKind, CoordMsg, DeviceInfo, JobId, PROTOCOL_VERSION, WorkerMsg, WorkspaceSpec, agents};

use crate::exec::ExecCtx;
use crate::telemetry::{Policy, ProcSnapshot, Probe, Simulation};

#[derive(Clone, Debug)]
pub struct WorkerConfig {
    /// `host:port` or a ws/http URL; `None` discovers one on the LAN.
    pub coordinator: Option<String>,
    pub token: Option<String>,
    /// One-time pairing code, traded for a token that is then saved.
    pub pair_code: Option<String>,
    /// Pair, save the token, and exit without serving.
    pub pair_only: bool,
    pub name: Option<String>,
    pub device_id: Option<String>,
    pub data_dir: PathBuf,
    pub max_jobs: u32,
    pub reserve_mb: Option<u64>,
    pub tags: Vec<String>,
    pub sim: Simulation,
    pub policy: Policy,
    pub allow_path_workspaces: bool,
    /// Extra or overriding agent CLIs: kind -> executable.
    pub agents: Vec<(String, PathBuf)>,
    pub docker: bool,
}

impl WorkerConfig {
    pub fn new(data_dir: PathBuf) -> WorkerConfig {
        WorkerConfig {
            coordinator: None,
            token: None,
            pair_code: None,
            pair_only: false,
            name: None,
            device_id: None,
            data_dir,
            max_jobs: 4,
            reserve_mb: None,
            tags: vec![],
            sim: Simulation::default(),
            policy: Policy { min_battery: 20.0, only_when_charging: false },
            allow_path_workspaces: false,
            agents: vec![],
            docker: true,
        }
    }
}

/// Control a running worker (tests and the CLI's local demos).
#[derive(Debug)]
pub enum Control {
    /// Drop the connection and stay offline for a while; jobs keep running.
    Disconnect(Duration),
    /// Stop every job and exit.
    Shutdown,
}

pub struct WorkerHandle {
    pub ctl: mpsc::UnboundedSender<Control>,
    pub task: tokio::task::JoinHandle<Result<()>>,
}

pub fn spawn(cfg: WorkerConfig) -> WorkerHandle {
    let (ctl, rx) = mpsc::unbounded_channel();
    WorkerHandle { ctl, task: tokio::spawn(run(cfg, rx)) }
}

struct Slot {
    cancel: Option<oneshot::Sender<()>>,
    pid: Option<u32>,
}

/// Everything waiting to reach the coordinator.
struct Outbox {
    q: VecDeque<WorkerMsg>,
    output_bytes: usize,
}

const OUTBOX_OUTPUT_CAP: usize = 8 << 20;

impl Outbox {
    fn push(&mut self, m: WorkerMsg) {
        if let WorkerMsg::JobOutput { chunk, .. } = &m {
            self.output_bytes += chunk.data.len();
            // Over the cap, drop the oldest output; never results.
            while self.output_bytes > OUTBOX_OUTPUT_CAP {
                let Some(i) = self.q.iter().position(|m| matches!(m, WorkerMsg::JobOutput { .. })) else { break };
                if let Some(WorkerMsg::JobOutput { chunk, .. }) = self.q.remove(i) {
                    self.output_bytes -= chunk.data.len();
                }
            }
        }
        self.q.push_back(m);
    }

    fn pop(&mut self) -> Option<WorkerMsg> {
        let m = self.q.pop_front()?;
        if let WorkerMsg::JobOutput { chunk, .. } = &m {
            self.output_bytes -= chunk.data.len();
        }
        Some(m)
    }
}

struct Worker {
    cfg: WorkerConfig,
    info: DeviceInfo,
    token: String,
    probe: Probe,
    procs: watch::Receiver<Arc<ProcSnapshot>>,
    jobs: HashMap<JobId, Slot>,
    outbox: Outbox,
    out_tx: mpsc::UnboundedSender<WorkerMsg>,
    out_rx: mpsc::UnboundedReceiver<WorkerMsg>,
    agent_paths: HashMap<String, PathBuf>,
    heartbeat: Duration,
    shutting_down: bool,
}

enum SessionEnd {
    Lost,
    Offline(Duration),
    Shutdown,
}

pub async fn run(mut cfg: WorkerConfig, mut ctl: mpsc::UnboundedReceiver<Control>) -> Result<()> {
    std::fs::create_dir_all(&cfg.data_dir).with_context(|| format!("cannot create {}", cfg.data_dir.display()))?;
    if let Ok(abs) = std::path::absolute(&cfg.data_dir) {
        cfg.data_dir = abs;
    }
    let device_id = match cfg.device_id.clone() {
        Some(id) => id,
        None => load_or_create(&cfg.data_dir.join("device-id"), weft_proto::new_id)?,
    };

    if cfg.coordinator.is_none() {
        info!("looking for a coordinator on the LAN…");
        loop {
            if let Some(addr) = net::discover(Duration::from_secs(5)).await? {
                info!(%addr, "found a coordinator");
                cfg.coordinator = Some(addr);
                break;
            }
        }
    }
    let addr = cfg.coordinator.clone().unwrap();

    let token_file = cfg.data_dir.join("token");
    if cfg.pair_only && cfg.pair_code.is_none() {
        bail!("--pair-only needs --pair <code>");
    }
    let token = match (&cfg.token, &cfg.pair_code) {
        (Some(t), _) => t.clone(),
        (None, Some(code)) => {
            let name = cfg.name.clone().unwrap_or_else(hostname);
            let t = net::pair(&addr, code, &name).await?;
            write_private(&token_file, &t)?;
            info!("paired with the coordinator; token saved");
            if cfg.pair_only {
                println!("Paired with {addr}. Token saved in {}.", token_file.display());
                return Ok(());
            }
            t
        }
        (None, None) => std::fs::read_to_string(&token_file)
            .map(|t| t.trim().to_string())
            .context("no token: pass --token, or --pair <code> from the coordinator")?,
    };

    let mut probe = Probe::new(&cfg.data_dir, cfg.sim.clone());
    let platform = probe.platform();
    let first = probe.resources(0, &cfg.policy);
    let mut agent_paths: HashMap<String, PathBuf> = HashMap::new();
    for def in agents::KNOWN {
        if let Some(p) = def.binaries.iter().find_map(|b| platform::which(b)) {
            agent_paths.insert(def.kind.to_string(), p);
        }
    }
    for (kind, path) in &cfg.agents {
        agent_paths.insert(kind.to_ascii_lowercase(), path.clone());
    }
    let mut backends = vec![BackendKind::Process];
    if cfg.docker && platform::which("docker").is_some() {
        backends.push(BackendKind::Docker);
    }
    let mut agent_list: Vec<AgentInfo> =
        agent_paths.iter().map(|(k, p)| AgentInfo { kind: k.clone(), path: p.display().to_string() }).collect();
    agent_list.sort_by(|a, b| a.kind.cmp(&b.kind));

    let info = DeviceInfo {
        device_id,
        name: cfg.name.clone().unwrap_or_else(hostname),
        platform,
        os_version: System::os_version(),
        arch: std::env::consts::ARCH.to_string(),
        hostname: hostname(),
        backends,
        agents: agent_list,
        tags: cfg.tags.clone(),
        max_concurrent_jobs: cfg.max_jobs.max(1),
        reserve_mb: cfg.reserve_mb.unwrap_or_else(|| platform::default_reserve_mb(platform, first.mem_total_mb)),
        worker_version: env!("CARGO_PKG_VERSION").into(),
    };
    info!(
        name = %info.name, id = %info.device_id, platform = platform.as_str(),
        mem_mb = first.mem_total_mb, reserve_mb = info.reserve_mb, agents = ?agent_paths.keys().collect::<Vec<_>>(),
        "worker starting"
    );

    // One process-table refresh per second, shared by every job's limit checks.
    let (procs_tx, procs) = watch::channel(Arc::new(ProcSnapshot::default()));
    let monitor_sim = cfg.sim.clone();
    let monitor_dir = cfg.data_dir.clone();
    let monitor = tokio::task::spawn_blocking(move || {
        let mut p = Probe::new(&monitor_dir, monitor_sim);
        loop {
            if procs_tx.send(Arc::new(p.processes())).is_err() {
                return;
            }
            std::thread::sleep(Duration::from_secs(1));
        }
    });

    platform::acquire_wake_lock();
    let (out_tx, out_rx) = mpsc::unbounded_channel();
    let mut w = Worker {
        cfg,
        info,
        token,
        probe,
        procs,
        jobs: HashMap::new(),
        outbox: Outbox { q: VecDeque::new(), output_bytes: 0 },
        out_tx,
        out_rx,
        agent_paths,
        heartbeat: Duration::from_secs(2),
        shutting_down: false,
    };
    platform::notify_status(0);

    let result = w.connect_loop(&addr, &mut ctl).await;
    platform::release_wake_lock();
    drop(w);
    monitor.abort();
    result
}

impl Worker {
    async fn connect_loop(&mut self, addr: &str, ctl: &mut mpsc::UnboundedReceiver<Control>) -> Result<()> {
        let url = net::worker_url(addr);
        let mut backoff = Duration::from_millis(500);
        loop {
            if self.shutting_down && self.jobs.is_empty() {
                return Ok(());
            }
            let end = match tokio_tungstenite::connect_async(url.as_str()).await {
                Ok((ws, _)) => {
                    backoff = Duration::from_millis(500);
                    self.session(ws, ctl).await?
                }
                Err(e) => {
                    warn!(error = %e, %url, "cannot reach the coordinator; retrying in {:?}", backoff);
                    SessionEnd::Lost
                }
            };
            let pause = match end {
                SessionEnd::Shutdown => {
                    self.stop_all();
                    // Give jobs a moment to report, best effort.
                    self.offline(Duration::from_secs(2), ctl).await;
                    return Ok(());
                }
                SessionEnd::Offline(d) => d,
                SessionEnd::Lost => {
                    let jitter = Duration::from_millis(weft_proto::now_ms() as u64 % 250);
                    let d = backoff + jitter;
                    backoff = (backoff * 2).min(Duration::from_secs(15));
                    d
                }
            };
            if self.offline(pause, ctl).await {
                self.stop_all();
                self.offline(Duration::from_secs(2), ctl).await;
                return Ok(());
            }
        }
    }

    /// Wait while disconnected, keeping job messages in the outbox.
    /// Returns true if asked to shut down.
    async fn offline(&mut self, d: Duration, ctl: &mut mpsc::UnboundedReceiver<Control>) -> bool {
        let sleep = tokio::time::sleep(d);
        tokio::pin!(sleep);
        loop {
            tokio::select! {
                _ = &mut sleep => return false,
                Some(m) = self.out_rx.recv() => self.track(m),
                c = ctl.recv() => match c {
                    Some(Control::Shutdown) => { self.shutting_down = true; return true; }
                    Some(Control::Disconnect(_)) => {}
                    None => {}
                },
            }
        }
    }

    /// Note job-level facts from executor messages, then queue them.
    fn track(&mut self, m: WorkerMsg) {
        if let WorkerMsg::JobStarted { job_id, pid } = &m {
            if let Some(s) = self.jobs.get_mut(job_id) {
                s.pid = *pid;
            }
        }
        self.outbox.push(m);
    }

    fn stop_all(&mut self) {
        for slot in self.jobs.values_mut() {
            if let Some(c) = slot.cancel.take() {
                let _ = c.send(());
            }
        }
    }

    fn jobs_mem_mb(&self) -> u64 {
        let snap = self.procs.borrow();
        self.jobs.values().filter_map(|s| s.pid).map(|pid| snap.tree_mem_mb(pid)).sum()
    }

    async fn session<S>(&mut self, ws: S, ctl: &mut mpsc::UnboundedReceiver<Control>) -> Result<SessionEnd>
    where
        S: futures_util::Stream<Item = Result<Message, tokio_tungstenite::tungstenite::Error>>
            + futures_util::Sink<Message, Error = tokio_tungstenite::tungstenite::Error>
            + Unpin,
    {
        let (mut sink, mut stream) = ws.split();
        let resources = self.probe.resources(self.jobs_mem_mb(), &self.cfg.policy);
        let hello = WorkerMsg::Hello {
            protocol: PROTOCOL_VERSION,
            token: self.token.clone(),
            device: self.info.clone(),
            resources,
            running_jobs: self.jobs.keys().cloned().collect(),
        };
        sink.send(text(&hello)).await?;

        match tokio::time::timeout(Duration::from_secs(10), stream.next()).await {
            Ok(Some(Ok(Message::Text(t)))) => match serde_json::from_str::<CoordMsg>(&t) {
                Ok(CoordMsg::Welcome { heartbeat_ms, .. }) => {
                    self.heartbeat = Duration::from_millis(heartbeat_ms.clamp(250, 60_000));
                }
                Ok(CoordMsg::Refused { reason }) => {
                    if reason.contains("token") || reason.contains("protocol") {
                        bail!("coordinator refused this worker: {reason}");
                    }
                    warn!(%reason, "coordinator refused the connection");
                    return Ok(SessionEnd::Lost);
                }
                _ => return Ok(SessionEnd::Lost),
            },
            _ => return Ok(SessionEnd::Lost),
        }
        info!(running = self.jobs.len(), queued = self.outbox.q.len(), "connected to the coordinator");

        // Deliver what piled up while offline, in order. The Hello listed
        // jobs whose results are in here, so the coordinator still owns them.
        while let Some(m) = self.outbox.pop() {
            let exited = exited_id(&m);
            if sink.send(text(&m)).await.is_err() {
                self.outbox.q.push_front(m);
                return Ok(SessionEnd::Lost);
            }
            if let Some(id) = exited {
                self.jobs.remove(&id);
            }
        }
        platform::notify_status(self.jobs.len());

        let mut tick = tokio::time::interval(self.heartbeat);
        tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        loop {
            tokio::select! {
                _ = tick.tick() => {
                    let resources = self.probe.resources(self.jobs_mem_mb(), &self.cfg.policy);
                    let m = WorkerMsg::Telemetry { resources, running_jobs: self.jobs.keys().cloned().collect() };
                    if sink.send(text(&m)).await.is_err() { return Ok(SessionEnd::Lost); }
                }
                Some(m) = self.out_rx.recv() => {
                    if let WorkerMsg::JobStarted { job_id, pid } = &m {
                        if let Some(s) = self.jobs.get_mut(job_id) { s.pid = *pid; }
                    }
                    let exited = exited_id(&m);
                    if sink.send(text(&m)).await.is_err() {
                        self.outbox.push(m);
                        return Ok(SessionEnd::Lost);
                    }
                    if let Some(id) = exited {
                        self.jobs.remove(&id);
                        platform::notify_status(self.jobs.len());
                    }
                }
                msg = stream.next() => match msg {
                    Some(Ok(Message::Text(t))) => match serde_json::from_str::<CoordMsg>(&t) {
                        Ok(CoordMsg::Refused { reason }) => {
                            warn!(%reason, "coordinator closed this session");
                            return Ok(SessionEnd::Lost);
                        }
                        Ok(m) => {
                            if let Some(reply) = self.handle(m) {
                                if sink.send(text(&reply)).await.is_err() { return Ok(SessionEnd::Lost); }
                            }
                        }
                        Err(e) => warn!(error = %e, "unparseable coordinator message"),
                    },
                    Some(Ok(Message::Close(_))) | None | Some(Err(_)) => {
                        warn!("lost the coordinator connection");
                        return Ok(SessionEnd::Lost);
                    }
                    _ => {}
                },
                c = ctl.recv() => match c {
                    Some(Control::Disconnect(d)) => {
                        let _ = sink.close().await;
                        return Ok(SessionEnd::Offline(d));
                    }
                    Some(Control::Shutdown) => {
                        self.shutting_down = true;
                        return Ok(SessionEnd::Shutdown);
                    }
                    None => {}
                },
            }
        }
    }

    fn handle(&mut self, m: CoordMsg) -> Option<WorkerMsg> {
        match m {
            CoordMsg::StartJob { job_id, attempt, spec } => {
                if let Some(reason) = self.refuse(&job_id, &spec) {
                    return Some(WorkerMsg::JobRejected { job_id, reason });
                }
                info!(job = %job_id, attempt, what = %spec.kind.summary(), "starting job");
                let (cancel_tx, cancel_rx) = oneshot::channel();
                self.jobs.insert(job_id.clone(), Slot { cancel: Some(cancel_tx), pid: None });
                platform::notify_status(self.jobs.len());
                let ctx = ExecCtx {
                    data_dir: self.cfg.data_dir.clone(),
                    out: self.out_tx.clone(),
                    procs: self.procs.clone(),
                    agents: self.agent_paths.clone(),
                    allow_path_workspaces: self.cfg.allow_path_workspaces,
                };
                let out = self.out_tx.clone();
                tokio::spawn(async move {
                    let outcome = exec::run(job_id.clone(), attempt, spec, ctx, cancel_rx).await;
                    info!(job = %job_id, reason = ?outcome.reason, code = ?outcome.exit_code, "job ended");
                    let _ = out.send(WorkerMsg::JobExited { job_id, outcome });
                });
                None
            }
            CoordMsg::CancelJob { job_id } | CoordMsg::DropJob { job_id } => {
                if let Some(c) = self.jobs.get_mut(&job_id).and_then(|s| s.cancel.take()) {
                    info!(job = %job_id, "stopping job");
                    let _ = c.send(());
                }
                None
            }
            CoordMsg::Welcome { .. } | CoordMsg::Refused { .. } => None,
        }
    }

    fn refuse(&self, job_id: &str, spec: &weft_proto::JobSpec) -> Option<String> {
        if self.jobs.contains_key(job_id) {
            return Some("already running here".into());
        }
        if self.jobs.len() as u32 >= self.info.max_concurrent_jobs {
            return Some("at its job limit".into());
        }
        if !self.info.backends.contains(&spec.backend) {
            return Some(format!("no {:?} backend", spec.backend).to_lowercase());
        }
        if matches!(spec.workspace, WorkspaceSpec::Path { .. }) && !self.cfg.allow_path_workspaces {
            return Some("existing-directory workspaces are disabled".into());
        }
        None
    }
}

fn exited_id(m: &WorkerMsg) -> Option<JobId> {
    match m {
        WorkerMsg::JobExited { job_id, .. } => Some(job_id.clone()),
        _ => None,
    }
}

fn text(m: &WorkerMsg) -> Message {
    Message::Text(serde_json::to_string(m).unwrap_or_default().into())
}

pub fn hostname() -> String {
    System::host_name().unwrap_or_else(|| "device".into())
}

struct System;

impl System {
    fn host_name() -> Option<String> {
        sysinfo::System::host_name().ok()
    }

    fn os_version() -> String {
        let name = sysinfo::System::name().unwrap_or_default();
        let ver = sysinfo::System::os_version().unwrap_or_default();
        format!("{name} {ver}").trim().to_string()
    }
}

fn load_or_create(path: &std::path::Path, make: impl FnOnce() -> String) -> Result<String> {
    if let Ok(s) = std::fs::read_to_string(path) {
        let s = s.trim().to_string();
        if !s.is_empty() {
            return Ok(s);
        }
    }
    let v = make();
    std::fs::write(path, &v)?;
    Ok(v)
}

fn write_private(path: &std::path::Path, contents: &str) -> Result<()> {
    std::fs::write(path, contents)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use weft_proto::{LogChunk, Stream};

    #[test]
    fn outbox_drops_oldest_output_never_results() {
        let mut o = Outbox { q: VecDeque::new(), output_bytes: 0 };
        let out = |n: usize| WorkerMsg::JobOutput {
            job_id: "j".into(),
            chunk: LogChunk { seq: 0, stream: Stream::Stdout, data: "x".repeat(n), ts_ms: 0 },
        };
        o.push(out(OUTBOX_OUTPUT_CAP - 10));
        o.push(WorkerMsg::JobRejected { job_id: "j".into(), reason: "r".into() });
        o.push(out(100));
        assert_eq!(o.q.len(), 2);
        assert!(matches!(o.q[0], WorkerMsg::JobRejected { .. }));
        assert_eq!(o.output_bytes, 100);
        o.pop();
        o.pop();
        assert_eq!(o.output_bytes, 0);
    }
}
