use std::path::PathBuf;

use clap::{Parser, Subcommand};
use mito_proto::Platform;
use mito_worker::telemetry::{Policy, Simulation};
use mito_worker::{WorkerConfig, platform};

/// Mitochondria worker: lends this device's CPU, memory and agents to your network.
#[derive(Parser)]
#[command(name = "mito-worker", version, args_conflicts_with_subcommands = true)]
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
        /// Print "tick N" this often (ms) while holding.
        #[arg(long, default_value_t = 0)]
        tick_ms: u64,
    },
    /// Report whether stdin and stdout are terminals, then echo each line
    /// typed ("got:LINE") until "quit" (a test helper for terminal jobs).
    #[command(hide = true)]
    TtyProbe,
    /// Print what this device would report, then exit.
    Info {
        #[command(flatten)]
        run: RunArgs,
    },
    /// Show or clear what Mitochondria keeps on this device (finished job folders,
    /// snapshots, the Linux box's package caches and /tmp).
    Clean {
        /// Comma-separated: workspaces, snapshots, box-packages, box-tmp (default: all).
        #[arg(long, value_delimiter = ',')]
        what: Vec<String>,
        /// Only report what would be freed.
        #[arg(long)]
        dry_run: bool,
        /// Print one JSON object instead of plain lines.
        #[arg(long)]
        json: bool,
        #[arg(long, env = "MITO_WORKER_DIR")]
        data_dir: Option<PathBuf>,
        #[arg(long, env = "MITO_BOX_DIR")]
        box_dir: Option<PathBuf>,
    },
    /// The Linux box (phones): an Ubuntu filesystem that jobs can run inside.
    #[command(name = "box")]
    LinuxBox {
        #[command(subcommand)]
        cmd: BoxCmd,
    },
}

#[derive(Subcommand)]
enum BoxCmd {
    /// Check a downloaded Ubuntu Base archive and unpack it as the box.
    Install {
        /// The downloaded .tar.gz.
        #[arg(long)]
        archive: PathBuf,
        /// Its expected SHA-256 (hex).
        #[arg(long)]
        sha256: String,
        #[arg(long, env = "MITO_BOX_DIR")]
        dir: Option<PathBuf>,
    },
    /// Say whether the box is installed and how much disk it takes.
    Status {
        #[arg(long, env = "MITO_BOX_DIR")]
        dir: Option<PathBuf>,
        #[arg(long, env = "MITO_PROOT")]
        proot: Option<PathBuf>,
    },
    /// Delete the box and everything installed into it.
    Remove {
        #[arg(long, env = "MITO_BOX_DIR")]
        dir: Option<PathBuf>,
    },
}

#[derive(clap::Args, Clone)]
struct RunArgs {
    /// Coordinator address (host:port or ws://host:port). Omit to discover one on the LAN.
    #[arg(long, short, env = "MITO_COORDINATOR")]
    coordinator: Option<String>,
    /// Access token. Visible to other local users in `ps`; prefer --token-file,
    /// or just pair once (the token is saved in the data dir).
    #[arg(long, env = "MITO_TOKEN", hide_env_values = true)]
    token: Option<String>,
    /// Read the access token from this file (preferred over --token).
    #[arg(long, env = "MITO_TOKEN_FILE")]
    token_file: Option<PathBuf>,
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
    #[arg(long, env = "MITO_WORKER_DIR")]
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
    /// Don't tell the network which toolchains (node, python, go...) are installed.
    #[arg(long, env = "MITO_NO_TOOLCHAINS")]
    no_toolchains: bool,
    /// Most memory Mitochondria's jobs may use together, e.g. 6G or 1500M (default:
    /// everything above the reserve). `0` means no limit, and also ignores
    /// limits saved from an earlier change made from another device.
    #[arg(long, value_parser = parse_share_mem)]
    share_mem: Option<u64>,
    /// Don't let other devices change the sharing limits.
    #[arg(long)]
    no_remote_share: bool,
    /// Most CPU cores Mitochondria's jobs may reserve.
    #[arg(long)]
    share_cpus: Option<f32>,
    /// Most disk Mitochondria's job workspaces may use, e.g. 20G.
    #[arg(long, value_parser = parse_size_mb)]
    share_disk: Option<u64>,
    /// Hours to keep a finished job's workspace before removing it.
    #[arg(long, default_value_t = 24.0)]
    keep_workspaces_hours: f64,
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
    /// proot executable: enables the Linux box backend once `box install` has run.
    #[arg(long, env = "MITO_PROOT")]
    proot: Option<PathBuf>,
    /// proot's loader (needed on Android, where proot can't exec one it writes).
    #[arg(long, env = "MITO_PROOT_LOADER")]
    proot_loader: Option<PathBuf>,
    /// Where the Linux box lives (default: `box` inside the data directory).
    #[arg(long, env = "MITO_BOX_DIR")]
    box_dir: Option<PathBuf>,
    /// JSON file whose changes apply while the worker runs: share_mem_mb (0 is
    /// no limit), min_battery, only_charging, remote_share. The phone app writes it.
    #[arg(long, env = "MITO_SETTINGS_FILE")]
    settings_file: Option<PathBuf>,
}

fn parse_agent(s: &str) -> Result<(String, PathBuf), String> {
    let (k, p) = s.split_once('=').ok_or("expected kind=path")?;
    Ok((k.trim().to_string(), PathBuf::from(p.trim())))
}

/// "6G", "6GB", "1500M", "1.5g" or a plain number of MB.
fn parse_size_mb(s: &str) -> Result<u64, String> {
    let t = s.trim().to_ascii_lowercase();
    let t = t.strip_suffix('b').unwrap_or(&t);
    let (num, mult) = match t.chars().last() {
        Some('t') => (&t[..t.len() - 1], 1024.0 * 1024.0),
        Some('g') => (&t[..t.len() - 1], 1024.0),
        Some('m') => (&t[..t.len() - 1], 1.0),
        _ => (t, 1.0),
    };
    let v: f64 = num.trim().parse().map_err(|_| format!("not a size: {s} (try 6G or 1500M)"))?;
    if v <= 0.0 {
        return Err("size must be positive".into());
    }
    Ok((v * mult).round() as u64)
}

fn parse_share_mem(s: &str) -> Result<u64, String> {
    if matches!(s.trim(), "0" | "none") { Ok(0) } else { parse_size_mb(s) }
}

fn parse_platform(s: &str) -> Result<Platform, String> {
    Platform::parse(s).ok_or_else(|| format!("unknown platform {s}"))
}

fn default_data_dir() -> PathBuf {
    mito_proto::home_dir().join("worker")
}

fn config(a: RunArgs) -> anyhow::Result<WorkerConfig> {
    let data_dir = a.data_dir.unwrap_or_else(default_data_dir);
    let box_dir = a.box_dir.unwrap_or_else(|| data_dir.join("box"));
    let mut c = WorkerConfig::new(data_dir);
    c.linux_box = a.proot.map(|proot| mito_worker::linuxbox::BoxConfig { dir: box_dir, proot, loader: a.proot_loader });
    c.coordinator = a.coordinator;
    c.token = resolve_token(a.token, a.token_file.as_deref())?;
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
    c.toolchains = !a.no_toolchains;
    c.sim = Simulation { mem_mb: a.sim_mem_mb, cpus: a.sim_cpus, battery: a.sim_battery, platform: a.sim_platform };
    c.remote_share = !a.no_remote_share;
    c.sharing_pinned = a.share_mem.is_some() || a.share_cpus.is_some() || a.share_disk.is_some();
    c.sharing = mito_worker::Sharing { mem_mb: a.share_mem.filter(|m| *m > 0), cpus: a.share_cpus, disk_mb: a.share_disk, paused: false };
    c.keep_workspaces = std::time::Duration::from_secs_f64(a.keep_workspaces_hours.max(0.0) * 3600.0);
    Ok(c)
}

/// The token file wins over --token / MITO_TOKEN.
fn resolve_token(token: Option<String>, file: Option<&std::path::Path>) -> anyhow::Result<Option<String>> {
    let Some(path) = file else { return Ok(token) };
    let t = std::fs::read_to_string(path).map_err(|e| anyhow::anyhow!("cannot read token file {}: {e}", path.display()))?;
    let t = t.trim();
    anyhow::ensure!(!t.is_empty(), "token file {} is empty", path.display());
    Ok(Some(t.to_string()))
}


fn box_config(dir: Option<PathBuf>, proot: Option<PathBuf>) -> mito_worker::linuxbox::BoxConfig {
    mito_worker::linuxbox::BoxConfig { dir: dir.unwrap_or_else(|| default_data_dir().join("box")), proot: proot.unwrap_or_default(), loader: None }
}

/// `mito-worker box …`: each prints plain lines the Android app reads.
fn box_command(cmd: BoxCmd) -> anyhow::Result<()> {
    use mito_worker::linuxbox::Progress;
    match cmd {
        BoxCmd::Install { archive, sha256, dir } => {
            let cfg = box_config(dir, None);
            mito_worker::linuxbox::install(&cfg, &archive, &sha256, |p| match p {
                Progress::Verifying => println!("verifying"),
                Progress::Unpacking { files } => println!("unpacking {files}"),
                Progress::Done { files } => println!("done {files}"),
            })
            .map_err(anyhow::Error::msg)?;
            Ok(())
        }
        BoxCmd::Status { dir, proot } => {
            let cfg = box_config(dir, proot);
            println!("installed {}", cfg.is_installed());
            println!("size_mb {}", cfg.size_mb());
            Ok(())
        }
        BoxCmd::Remove { dir } => {
            let cfg = box_config(dir, None);
            cfg.remove()?;
            println!("removed");
            Ok(())
        }
    }
}

/// `mito-worker clean`: with `--dry-run` it only measures.
fn clean_command(what: Vec<String>, dry_run: bool, json: bool, data_dir: Option<PathBuf>, box_dir: Option<PathBuf>) -> anyhow::Result<()> {
    use mito_worker::clean;
    let data_dir = data_dir.unwrap_or_else(default_data_dir);
    let box_root = box_dir.unwrap_or_else(|| data_dir.join("box")).join("rootfs");
    let kinds: Vec<mito_proto::CleanKind> = if what.is_empty() {
        mito_proto::CleanKind::ALL.to_vec()
    } else {
        what.iter()
            .map(|w| mito_proto::CleanKind::parse(w).ok_or_else(|| anyhow::anyhow!("unknown cache '{w}' (workspaces, snapshots, box-packages, box-tmp)")))
            .collect::<Result<_, _>>()?
    };
    let (running, busy) = clean::read_running(&data_dir);
    let report = clean::clean(&data_dir, Some(&box_root), &running, busy, &kinds, dry_run);
    let items = clean::measure(&data_dir, Some(&box_root), &running, busy);
    if json {
        println!("{}", serde_json::json!({ "items": items, "freed_mb": report.freed_mb, "skipped": report.skipped, "dry_run": dry_run }));
    } else {
        for i in &items {
            println!("{:<13} {:>6} MB{}", i.kind.as_str(), i.mb, if i.in_use { "  (in use)" } else { "" });
        }
        for s in &report.skipped {
            println!("skipped {s}");
        }
        println!("{} {} MB", if dry_run { "would free" } else { "freed" }, report.freed_mb);
    }
    Ok(())
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let cli = Cli::parse();
    match cli.cmd {
        Some(Cmd::Stress { mb, secs, ramp_secs, busy, tick_ms }) => {
            mito_worker::stress::run(mb, secs, ramp_secs, busy, tick_ms);
            Ok(())
        }
        Some(Cmd::TtyProbe) => {
            mito_worker::stress::tty_probe();
            Ok(())
        }
        Some(Cmd::LinuxBox { cmd }) => box_command(cmd),
        Some(Cmd::Clean { what, dry_run, json, data_dir, box_dir }) => clean_command(what, dry_run, json, data_dir, box_dir),
        Some(Cmd::Info { run }) => {
            let c = config(run)?;
            let mut probe = mito_worker::telemetry::Probe::new(&c.data_dir, c.sim.clone());
            let r = probe.resources(0, &c.policy);
            println!("platform   {}", probe.platform().as_str());
            println!("termux     {}", platform::is_termux());
            println!("cpu        {} cores, {:.0}% busy", r.cpu_cores, r.cpu_usage);
            println!("memory     {} MB total, {} MB available", r.mem_total_mb, r.mem_available_mb);
            println!("reserve    {} MB", c.reserve_mb.unwrap_or_else(|| platform::default_reserve_mb(probe.platform(), r.mem_total_mb)));
            println!("disk       {} MB free of {} MB", r.disk_available_mb, r.disk_total_mb);
            let s = &c.sharing;
            let opt = |v: Option<u64>| v.map(|m| format!("{m} MB")).unwrap_or_else(|| "no limit".into());
            println!(
                "sharing    memory {}, cpus {}, disk {}",
                opt(s.mem_mb),
                s.cpus.map(|c| c.to_string()).unwrap_or_else(|| "all".into()),
                opt(s.disk_mb)
            );
            if let Some(b) = &r.battery {
                println!("battery    {:.0}%{}", b.percent, if b.charging { " (charging)" } else { "" });
            }
            println!("accepting  {}{}", r.accepting, r.not_accepting_reason.map(|s| format!(" ({s})")).unwrap_or_default());
            for def in mito_proto::agents::KNOWN {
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
            let settings_file = cli.run.settings_file.clone();
            let handle = mito_worker::spawn(config(cli.run)?);
            let ctl = handle.ctl.clone();
            if let Some(path) = settings_file {
                tokio::spawn(mito_worker::settings_file::watch(path, ctl.clone()));
            }
            tokio::spawn(async move {
                if tokio::signal::ctrl_c().await.is_ok() {
                    tracing::info!("shutting down; stopping jobs");
                    let _ = ctl.send(mito_worker::Control::Shutdown);
                }
            });
            handle.task.await?
        }
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn sizes() {
        assert_eq!(super::parse_size_mb("6G"), Ok(6144));
        assert_eq!(super::parse_size_mb("1.5gb"), Ok(1536));
        assert_eq!(super::parse_size_mb("1500M"), Ok(1500));
        assert_eq!(super::parse_size_mb("800"), Ok(800));
        assert!(super::parse_size_mb("lots").is_err());
        assert_eq!(super::parse_share_mem("0"), Ok(0));
        assert_eq!(super::parse_share_mem("2G"), Ok(2048));
    }

    #[test]
    fn token_file_wins_and_is_trimmed() {
        let f = std::env::temp_dir().join(format!("mito-tf-{}", std::process::id()));
        std::fs::write(&f, "  abc\n").unwrap();
        assert_eq!(super::resolve_token(Some("argv".into()), Some(&f)).unwrap().as_deref(), Some("abc"));
        assert_eq!(super::resolve_token(Some("argv".into()), None).unwrap().as_deref(), Some("argv"));
        std::fs::write(&f, "\n").unwrap();
        assert!(super::resolve_token(None, Some(&f)).is_err());
        std::fs::remove_file(&f).ok();
        assert!(super::resolve_token(None, Some(&f)).is_err());
    }
}
