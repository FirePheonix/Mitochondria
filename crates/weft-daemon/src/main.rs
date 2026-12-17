use std::process::ExitCode;

use clap::{Parser, Subcommand};
use weft_daemon::{Started, data_dir, read_control, service};

#[derive(Parser)]
#[command(name = "weftd", version, about = "The Weft background service")]
struct Cli {
    #[command(subcommand)]
    cmd: Option<Cmd>,
}

#[derive(Subcommand)]
enum Cmd {
    /// Run the daemon in the foreground (the default).
    Run,
    /// Start weftd automatically when you log in.
    Install,
    /// Stop starting weftd when you log in.
    Uninstall,
    /// Show whether weftd is running and whether it starts at login.
    Status,
}

async fn shutdown_signal() {
    #[cfg(unix)]
    {
        use tokio::signal::unix::{SignalKind, signal};
        if let Ok(mut term) = signal(SignalKind::terminate()) {
            tokio::select! {
                _ = tokio::signal::ctrl_c() => {}
                _ = term.recv() => {}
            }
            return;
        }
    }
    let _ = tokio::signal::ctrl_c().await;
}

#[tokio::main]
async fn main() -> ExitCode {
    tracing_subscriber::fmt()
        .with_env_filter(tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()))
        .init();
    match real_main(Cli::parse()).await {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("weftd: {e:#}");
            ExitCode::FAILURE
        }
    }
}

async fn real_main(cli: Cli) -> anyhow::Result<()> {
    let dir = data_dir();
    match cli.cmd.unwrap_or(Cmd::Run) {
        Cmd::Run => match weft_daemon::start(dir.clone()).await? {
            Started::AlreadyRunning(info) => {
                println!("weftd is already running (pid {}, port {})", info.pid, info.port);
                Ok(())
            }
            Started::Daemon(d) => {
                tracing::info!(port = d.info.port, dir = %dir.display(), "weftd is ready");
                d.run(shutdown_signal()).await
            }
        },
        Cmd::Install => {
            service::install()?;
            println!("weftd will start when you log in.");
            Ok(())
        }
        Cmd::Uninstall => {
            service::uninstall()?;
            println!("weftd will no longer start when you log in. A running daemon was left alone.");
            Ok(())
        }
        Cmd::Status => {
            match read_control(&dir) {
                Some(info) if weft_daemon::is_alive(&info).await => {
                    println!("running: pid {}, port {}, version {}", info.pid, info.port, info.version)
                }
                _ => println!("not running"),
            }
            println!("starts at login: {}", if service::is_enabled() { "yes" } else { "no" });
            Ok(())
        }
    }
}
