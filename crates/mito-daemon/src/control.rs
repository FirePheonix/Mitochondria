//! The control API: what the desktop app calls. Mirrors the Tauri commands.

use std::sync::Arc;

use axum::body::Bytes;
use axum::extract::{Request, State};
use axum::http::{HeaderMap, StatusCode, header};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use mito_runtime::Runtime;
use mito_worker::Sharing;

use crate::{ControlInfo, PROTOCOL, service};

#[derive(Clone)]
pub struct AppState {
    rt: Arc<Runtime>,
    token: Arc<String>,
}

impl AppState {
    pub fn new(rt: Arc<Runtime>, info: ControlInfo) -> AppState {
        AppState { rt, token: Arc::new(info.token) }
    }
}

/// An error answered as `{ "error": "<message>" }`.
struct Failure(StatusCode, String);

impl IntoResponse for Failure {
    fn into_response(self) -> Response {
        (self.0, Json(json!({ "error": self.1 }))).into_response()
    }
}

type Reply = Result<Json<Value>, Failure>;

fn fail(e: impl std::fmt::Display) -> Failure {
    Failure(StatusCode::BAD_REQUEST, e.to_string())
}

/// Parse a JSON body; an empty body is `{}`.
fn body<T: DeserializeOwned>(b: &Bytes) -> Result<T, Failure> {
    let raw: &[u8] = if b.iter().all(u8::is_ascii_whitespace) { b"{}" } else { b };
    serde_json::from_slice(raw).map_err(|e| fail(format!("bad request: {e}")))
}

fn ok<T: serde::Serialize>(v: T) -> Reply {
    serde_json::to_value(v).map(Json).map_err(|e| Failure(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))
}

pub fn router(state: AppState) -> Router {
    Router::new()
        .route("/control/version", get(version))
        .route("/control/state", get(get_state))
        .route("/control/host", post(host))
        .route("/control/join", post(join))
        .route("/control/leave", post(leave))
        .route("/control/sharing", post(sharing))
        .route("/control/api", post(api))
        .route("/control/service", get(service_get).post(service_set))
        .layer(middleware::from_fn_with_state(state.clone(), guard))
        .with_state(state)
}

/// Is `host` (a `Host` header value or an Origin's authority) this machine's loopback?
fn loopback(authority: &str) -> bool {
    let host = match authority.strip_prefix('[') {
        Some(rest) => rest.split(']').next().unwrap_or(""),
        None => authority.rsplit_once(':').map_or(authority, |(h, _)| h),
    };
    matches!(host.to_ascii_lowercase().as_str(), "127.0.0.1" | "localhost" | "::1")
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

fn origin_ok(h: &HeaderMap) -> bool {
    match h.get(header::ORIGIN) {
        None => true,
        Some(o) => o
            .to_str()
            .ok()
            .and_then(|o| o.strip_prefix("http://").or_else(|| o.strip_prefix("https://")))
            .is_some_and(loopback),
    }
}

async fn guard(State(s): State<AppState>, req: Request, next: Next) -> Response {
    let h = req.headers();
    // Host first (against DNS rebinding), then the token.
    let host_ok = h.get(header::HOST).and_then(|v| v.to_str().ok()).is_some_and(loopback);
    if !host_ok || !origin_ok(h) {
        return Failure(StatusCode::FORBIDDEN, "requests must come from this computer".into()).into_response();
    }
    let given = h.get(header::AUTHORIZATION).and_then(|v| v.to_str().ok()).and_then(|v| v.strip_prefix("Bearer "));
    if !given.is_some_and(|t| constant_time_eq(t.as_bytes(), s.token.as_bytes())) {
        return Failure(StatusCode::UNAUTHORIZED, "missing or wrong token".into()).into_response();
    }
    next.run(req).await
}

async fn version() -> Reply {
    ok(json!({ "version": env!("CARGO_PKG_VERSION"), "protocol": PROTOCOL }))
}

async fn get_state(State(s): State<AppState>) -> Reply {
    ok(s.rt.snapshot().await)
}

#[derive(Deserialize, Default)]
struct HostArgs {
    name: Option<String>,
}

async fn host(State(s): State<AppState>, b: Bytes) -> Reply {
    let a: HostArgs = body(&b)?;
    s.rt.host(a.name).await.map_err(fail)?;
    ok(s.rt.snapshot().await)
}

#[derive(Deserialize)]
struct JoinArgs {
    #[serde(default)]
    address: String,
    code: String,
    name: Option<String>,
}

async fn join(State(s): State<AppState>, b: Bytes) -> Reply {
    let a: JoinArgs = body(&b)?;
    s.rt.join(&a.address, &a.code, a.name).await.map_err(fail)?;
    ok(s.rt.snapshot().await)
}

async fn leave(State(s): State<AppState>) -> Reply {
    s.rt.leave().await.map_err(fail)?;
    ok(s.rt.snapshot().await)
}

#[derive(Deserialize)]
struct SharingArgs {
    sharing: Sharing,
}

async fn sharing(State(s): State<AppState>, b: Bytes) -> Reply {
    let a: SharingArgs = body(&b)?;
    s.rt.set_sharing(a.sharing).await.map_err(fail)?;
    ok(s.rt.snapshot().await)
}

#[derive(Deserialize)]
struct ApiArgs {
    method: String,
    path: String,
    body: Option<Value>,
}

async fn api(State(s): State<AppState>, b: Bytes) -> Reply {
    let a: ApiArgs = body(&b)?;
    ok(s.rt.api(&a.method, &a.path, a.body).await.map_err(fail)?)
}

async fn service_get() -> Reply {
    let enabled = tokio::task::spawn_blocking(service::is_enabled).await.unwrap_or(false);
    ok(json!({ "enabled": enabled }))
}

#[derive(Deserialize)]
struct ServiceArgs {
    enabled: bool,
}

async fn service_set(b: Bytes) -> Reply {
    let a: ServiceArgs = body(&b)?;
    let r = tokio::task::spawn_blocking(move || if a.enabled { service::install() } else { service::uninstall() }).await;
    match r {
        Ok(Ok(())) => {}
        Ok(Err(e)) => return Err(Failure(StatusCode::INTERNAL_SERVER_ERROR, format!("{e:#}"))),
        Err(e) => return Err(Failure(StatusCode::INTERNAL_SERVER_ERROR, e.to_string())),
    }
    service_get().await
}
