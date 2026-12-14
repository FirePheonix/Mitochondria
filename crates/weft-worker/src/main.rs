use std::path::PathBuf;

use clap::{Parser, Subcommand};
use weft_proto::Platform;
use weft_worker::telemetry::{Policy, Simulation};
use weft_worker::{WorkerConfig, platform};

/// Weft worker: lends this device's CPU, memory and agents to your network.
#[derive(Parser)]
#[command(name = "weft-worker", version, args_conflicts_with_subcommands = true)]
struct Cli {
    #[command(subcommand)]
    cmd: Option<Cmd>,
    #[command(flatten)]
    run: RunArgs,
}

// Parsed once at startup; the size difference does not matter.
#[allow(clippy::large_enum_variant)]
#[derive(Subcommand)]
enum Cmd {
    /// Hold memory and burn CPU for a while (a synthetic workload).
    Stress {
        #[arg(long, default_value_t = 256)]
        mb: u64,
        #[arg(long, default_value_t = 10)]
        secs: u64,
        /// Grow to full size over this many seconds.
        #[arg(long, default_value_t = 0)]
        ramp_secs: u64,
        /// Threads to keep busy.
        #[arg(long, default_value_t = 0)]
        busy: u32,
    },
    /// Print what this device would report, then exit.
    Info {
        #[command(flatten)]
        run: RunArgs,
    },
}

#[derive(clap::Args, Clone)]
struct RunArgs {
    /// Coordinator address (host:port or ws://host:port). Omit to discover one on the LAN.
    #[arg(long, short, env = "WEFT_COORDINATOR")]
    coordinator: Option<String>,
    /// Access token (saved after pairing, so usually only needed once).
    #[arg(long, env = "WEFT_TOKEN")]
    token: Option<String>,
    /// One-time pairing code shown by the coordinator.
    #[arg(long)]
    pair: Option<String>,
    /// With --pair: save the token and exit (for installers).
    #[arg(long)]
    pair_only: bool,
    /// Display name (default: hostname).
    #[arg(long, short)]
    name: Option<String>,
    /// Stable device id (default: generated and saved in the data dir).
    #[arg(long)]
    device_id: Option<String>,
    /// State directory: device id, token, job workspaces.
    #[arg(long, env = "WEFT_WORKER_DIR")]
    data_dir: Option<PathBuf>,
    /// Jobs to run at once.
    #[arg(long, default_value_t = 4)]
    max_jobs: u32,
    /// Memory (MB) always left free for the device itself.
    #[arg(long)]
    reserve_mb: Option<u64>,
    /// Labels jobs can require (repeatable).
    #[arg(long = "tag")]
    tags: Vec<String>,
    /// Stop taking work below this battery percentage unless charging.
    #[arg(long, default_value_t = 20.0)]
    min_battery: f32,
    /// Take work only while charging.
    #[arg(long)]
    only_charging: bool,
    /// Allow jobs to run in existing directories on this device.
    #[arg(long)]
    allow_path_workspaces: bool,
    /// Register an agent CLI: kind=path (repeatable).
    #[arg(long = "agent", value_parser = parse_agent)]
    agents: Vec<(String, PathBuf)>,
    /// Never offer the Docker backend.
    #[arg(long)]
    no_docker: bool,
    /// Simulate a device with this much memory (MB).
    #[arg(long)]
    sim_mem_mb: Option<u64>,
    /// Simulate this many CPU cores.
    #[arg(long)]
    sim_cpus: Option<u32>,
    /// Simulate a battery at this level (discharging).
    #[arg(long)]
    sim_battery: Option<f32>,
    /// Report this platform (linux, macos, windows, android).
    #[arg(long, value_parser = parse_platform)]
    sim_platform: Option<Platform>,
}

fn parse_agent(s: &str) -> Result<(String, PathBuf), String> {
    let (k, p) = s.split_once('=').ok_or("expected kind=path")?;
    Ok((k.trim().to_string(), PathBuf::from(p.trim())))
}

fn parse_platform(s: &str) -> Result<Platform, String> {
    Platform::parse(s).ok_or_else(|| format!("unknown platform {s}"))
}

fn default_data_dir() -> PathBuf {
    let home = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")).map(PathBuf::from);
    home.unwrap_or_else(|| PathBuf::from(".")).join(".weft").join("worker")
}

fn config(a: RunArgs) -> WorkerConfig {
    let mut c = WorkerConfig::new(a.data_dir.unwrap_or_else(default_data_dir));
    c.coordinator = a.coordinator;
    c.token = a.token;
    c.pair_code = a.pair;
    c.pair_only = a.pair_only;
    c.name = a.name;
    c.device_id = a.device_id;
    c.max_jobs = a.max_jobs;
    c.reserve_mb = a.reserve_mb;
    c.tags = a.tags;
    c.policy = Policy { min_battery: a.min_battery, only_when_charging: a.only_charging };
    c.allow_path_workspaces = a.allow_path_workspaces;
    c.agents = a.agents;
    c.docker = !a.no_docker;
    c.sim = Simulation { mem_mb: a.sim_mem_mb, cpus: a.sim_cpus, battery: a.sim_battery, platform: a.sim_platform };
    c
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let cli = Cli::parse();
    match cli.cmd {
        Some(Cmd::Stress { mb, secs, ramp_secs, busy }) => {
            weft_worker::stress::run(mb, secs, ramp_secs, busy);
            Ok(())
        }
        Some(Cmd::Info { run }) => {
            let c = config(run);
            let mut probe = weft_worker::telemetry::Probe::new(&c.data_dir, c.sim.clone());
            let r = probe.resources(0, &c.policy);
            println!("platform   {}", probe.platform().as_str());
            println!("termux     {}", platform::is_termux());
            println!("cpu        {} cores, {:.0}% busy", r.cpu_cores, r.cpu_usage);
            println!("memory     {} MB total, {} MB available", r.mem_total_mb, r.mem_available_mb);
            println!("reserve    {} MB", c.reserve_mb.unwrap_or_else(|| platform::default_reserve_mb(probe.platform(), r.mem_total_mb)));
            println!("disk       {} MB free of {} MB", r.disk_available_mb, r.disk_total_mb);
            if let Some(b) = &r.battery {
                println!("battery    {:.0}%{}", b.percent, if b.charging { " (charging)" } else { "" });
            }
            println!("accepting  {}{}", r.accepting, r.not_accepting_reason.map(|s| format!(" ({s})")).unwrap_or_default());
            for def in weft_proto::agents::KNOWN {
                let found = def.binaries.iter().find_map(|b| platform::which(b));
                println!("agent      {:<9} {}", def.kind, found.map(|p| p.display().to_string()).unwrap_or_else(|| "-".into()));
            }
            println!("docker     {}", platform::which("docker").map(|p| p.display().to_string()).unwrap_or_else(|| "-".into()));
            Ok(())
        }
        None => {
            tracing_subscriber::fmt()
                .with_env_filter(tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()))
                .init();
            let handle = weft_worker::spawn(config(cli.run));
            let ctl = handle.ctl.clone();
            tokio::spawn(async move {
                if tokio::signal::ctrl_c().await.is_ok() {
                    tracing::info!("shutting down; stopping jobs");
                    let _ = ctl.send(weft_worker::Control::Shutdown);
                }
            });
            handle.task.await?
        }
    }
}
