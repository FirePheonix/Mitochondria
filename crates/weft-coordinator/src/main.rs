use std::net::SocketAddr;
use std::path::PathBuf;

use clap::Parser;
use tracing::info;
use weft_coordinator::{Config, Coordinator, discovery, serve};

/// Weft coordinator: turns your devices into one execution network.
#[derive(Parser)]
#[command(name = "weft-coordinator", version)]
struct Args {
    /// Address to listen on (API, dashboard and worker WebSocket).
    #[arg(long, env = "WEFT_LISTEN", default_value = "0.0.0.0:7070")]
    listen: SocketAddr,
    /// Where the SQLite database lives.
    #[arg(long, env = "WEFT_DATA_DIR")]
    data_dir: Option<PathBuf>,
    /// Fixed admin token (otherwise one is generated and stored).
    #[arg(long, env = "WEFT_TOKEN")]
    token: Option<String>,
    /// Print the admin token and exit (the token is not printed at startup,
    /// so it does not end up in service logs).
    #[arg(long)]
    print_admin_token: bool,
    /// Seconds a job waits for its disconnected device before re-running elsewhere.
    #[arg(long, default_value_t = 30)]
    orphan_grace_secs: u64,
    /// Do not broadcast on the LAN for automatic worker discovery.
    #[arg(long)]
    no_discovery: bool,
    /// Name announced to workers.
    #[arg(long, default_value = "weft")]
    name: String,
}

pub fn default_data_dir() -> PathBuf {
    let home = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")).map(PathBuf::from);
    home.unwrap_or_else(|| PathBuf::from(".")).join(".weft").join("coordinator")
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()))
        .init();
    let args = Args::parse();
    let data_dir = args.data_dir.unwrap_or_else(default_data_dir);
    let config = Config {
        db_path: Some(data_dir.join("weft.db")),
        orphan_grace_ms: args.orphan_grace_secs as i64 * 1000,
        admin_token: args.token,
        ..Config::default()
    };
    let c = Coordinator::new(config)?;
    if args.print_admin_token {
        println!("{}", c.admin_token());
        return Ok(());
    }
    let listener = tokio::net::TcpListener::bind(args.listen).await?;
    let port = listener.local_addr()?.port();
    let (code, _) = c.new_pairing_code(weft_proto::Role::Worker);

    let host = if args.listen.ip().is_unspecified() { "localhost".to_string() } else { args.listen.ip().to_string() };
    info!(data = %data_dir.display(), "weft coordinator listening on {}", args.listen);
    println!();
    // The token is a secret and stdout often goes to a journal: never print it.
    println!("  Dashboard     http://{host}:{port}/");
    println!("  Admin token   run `weft-coordinator --print-admin-token` (same --data-dir) to show it");
    println!("  Pairing code  {code}   (valid 10 minutes; new ones from the dashboard)");
    println!("  Add a device  weft-worker --coordinator ws://<this-ip>:{port} --pair {code}");
    println!();

    if !args.no_discovery {
        tokio::spawn(discovery::announce(port, args.name));
    }
    serve(c, listener).await
}
