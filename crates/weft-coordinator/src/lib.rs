//! Weft coordinator: device registry, scheduler, job store and API.

pub mod api;
pub mod cron;
pub mod db;
pub mod discovery;
pub mod monitor;
pub mod scheduler;
pub mod schedules;
pub mod state;

use std::net::SocketAddr;
use std::sync::Arc;

pub use state::{Config, Coordinator};

/// Serve the API, dashboard and worker endpoint on `listener`, and run the
/// scheduler, until the process ends.
pub async fn serve(c: Arc<Coordinator>, listener: tokio::net::TcpListener) -> anyhow::Result<()> {
    tokio::spawn(c.clone().run());
    monitor::spawn(c.clone());
    tokio::spawn(schedules::run(c.clone()));
    let app = api::router(c);
    axum::serve(listener, app.into_make_service_with_connect_info::<SocketAddr>()).await?;
    Ok(())
}

/// Start a coordinator on an ephemeral localhost port (tests, demos).
/// Returns it and its base URL.
pub async fn spawn_local(config: Config) -> anyhow::Result<(Arc<Coordinator>, String)> {
    let c = Coordinator::new(config)?;
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await?;
    let url = format!("http://{}", listener.local_addr()?);
    tokio::spawn(serve(c.clone(), listener));
    Ok((c, url))
}
