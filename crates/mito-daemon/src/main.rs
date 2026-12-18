use std::process::ExitCode;

use clap::{Parser, Subcommand};
use mito_daemon::{Started, data_dir, read_control, service};

#[derive(Parser)]
#[command(name = "mitod", version, about = "The Mitochondria background service")]
struct Cli {
    #[command(subcommand)]
    cmd: Option<Cmd>,
}

#[derive(Subcommand)]
enum Cmd {
    /// Run the daemon in the foreground (the default).
    Run,
    /// Start mitod automatically when you log in.
    Install,
    /// Stop starting mitod when you log in.
    Uninstall,
    /// Show whether mitod is running and whether it starts at login.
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
            eprintln!("mitod: {e:#}");
            ExitCode::FAILURE
        }
    }
}

async fn real_main(cli: Cli) -> anyhow::Result<()> {
    let dir = data_dir();
    match cli.cmd.unwrap_or(Cmd::Run) {
        Cmd::Run => match mito_daemon::start(dir.clone()).await? {
            Started::AlreadyRunning(info) => {
                println!("mitod is already running (pid {}, port {})", info.pid, info.port);
                Ok(())
            }
            Started::Daemon(d) => {
                tracing::info!(port = d.info.port, dir = %dir.display(), "mitod is ready");
                d.run(shutdown_signal()).await
            }
        },
        Cmd::Install => {
            service::install()?;
            println!("mitod will start when you log in.");
            Ok(())
        }
        Cmd::Uninstall => {
            service::uninstall()?;
            println!("mitod will no longer start when you log in. A running daemon was left alone.");
            Ok(())
        }
        Cmd::Status => {
            match read_control(&dir) {
                Some(info) if mito_daemon::is_alive(&info).await => {
                    println!("running: pid {}, port {}, version {}", info.pid, info.port, info.version)
                }
                _ => println!("not running"),
            }
            println!("starts at login: {}", if service::is_enabled() { "yes" } else { "no" });
            Ok(())
        }
    }
}
