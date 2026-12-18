//! The schedule HTTP API end to end: create, list, pause, roles and guard rails.

use serde_json::{Value, json};
use mito_coordinator::{Config, spawn_local};
use mito_proto::Role;

const ADMIN: &str = "test-admin-token-0123456789";

fn client_token(c: &mito_coordinator::Coordinator, name: &str) -> String {
    let (code, _) = c.new_pairing_code(Role::Client);
    c.pair(&code, name).unwrap().token
}

async fn call(http: &reqwest::Client, method: reqwest::Method, url: &str, token: &str, body: Option<Value>) -> (u16, Value) {
    let mut r = http.request(method, url).bearer_auth(token);
    if let Some(b) = body {
        r = r.json(&b);
    }
    let resp = r.send().await.unwrap();
    let status = resp.status().as_u16();
    (status, resp.json().await.unwrap_or(Value::Null))
}

fn body(expr: &str, via: &str) -> Value {
    json!({
        "spec": { "kind": { "type": "shell", "script": "echo hi" } },
        "kind": "every", "expr": expr, "timezone": "UTC", "created_via": via
    })
}

#[tokio::test(flavor = "multi_thread")]
async fn schedules_over_http_with_roles_and_guard_rails() {
    let (c, base) = spawn_local(Config { admin_token: Some(ADMIN.into()), ..Config::default() }).await.unwrap();
    let alice = client_token(&c, "alice");
    let bob = client_token(&c, "bob");
    let http = reqwest::Client::new();
    let url = |p: &str| format!("{base}{p}");
    use reqwest::Method as M;

    // No token, no schedules.
    let r = http.get(url("/api/schedules")).send().await.unwrap();
    assert_eq!(r.status(), 401);

    let (st, s) = call(&http, M::POST, &url("/api/schedules"), &alice, Some(body("1h", "api"))).await;
    assert_eq!(st, 200, "{s}");
    let id = s["id"].as_str().unwrap().to_string();
    assert_eq!(s["state"], "active");

    // Everyone sees it; only its owner or an admin changes it.
    let (_, list) = call(&http, M::GET, &url("/api/schedules"), &bob, None).await;
    assert_eq!(list.as_array().unwrap().len(), 1);
    let (st, _) = call(&http, M::POST, &url(&format!("/api/schedules/{id}/pause")), &bob, Some(json!({}))).await;
    assert_eq!(st, 403);
    let (st, _) = call(&http, M::DELETE, &url(&format!("/api/schedules/{id}")), &bob, None).await;
    assert_eq!(st, 403);
    let (st, p) = call(&http, M::POST, &url(&format!("/api/schedules/{id}/pause")), &alice, Some(json!({}))).await;
    assert_eq!((st, p["state"].as_str()), (200, Some("paused")));
    let (st, r) = call(&http, M::POST, &url(&format!("/api/schedules/{id}/resume")), ADMIN, Some(json!({}))).await;
    assert_eq!((st, r["state"].as_str()), (200, Some("active")));

    // PATCH changes the timing and recomputes the next fire.
    let (st, p) = call(&http, M::PATCH, &url(&format!("/api/schedules/{id}")), &alice, Some(json!({ "expr": "2h", "name": "renamed" }))).await;
    assert_eq!(st, 200, "{p}");
    assert_eq!(p["name"], "renamed");

    // run-now starts a normal job tagged with the schedule.
    let (st, r) = call(&http, M::POST, &url(&format!("/api/schedules/{id}/run-now")), &alice, Some(json!({}))).await;
    assert_eq!(st, 200, "{r}");
    let job = c.job(r["job_id"].as_str().unwrap()).unwrap();
    assert_eq!(job.spec.env.get("MITO_SCHEDULE_ID"), Some(&id));
    let (_, runs) = call(&http, M::GET, &url(&format!("/api/schedules/{id}/runs")), &bob, None).await;
    assert_eq!(runs[0]["outcome"], "started");

    // Guard rails are enforced for requests marked as coming from MCP.
    let (st, e) = call(&http, M::POST, &url("/api/schedules"), &alice, Some(body("1m", "mcp"))).await;
    assert_eq!(st, 429, "{e}");
    assert!(e["error"].as_str().unwrap().contains("5 minutes"));
    let (st, ok) = call(&http, M::POST, &url("/api/schedules"), &alice, Some(body("10m", "mcp"))).await;
    assert_eq!(st, 200, "{ok}");
    assert_eq!(ok["depth"], 1);
    assert!(ok["expires_ms"].is_number());

    // Bad timing is a 400.
    let (st, _) = call(&http, M::POST, &url("/api/schedules"), &alice, Some(json!({ "spec": { "kind": { "type": "shell", "script": "x" } }, "kind": "cron", "expr": "nope" }))).await;
    assert_eq!(st, 400);

    let (st, _) = call(&http, M::DELETE, &url(&format!("/api/schedules/{id}")), &alice, None).await;
    assert_eq!(st, 200);
    let (st, _) = call(&http, M::GET, &url(&format!("/api/schedules/{id}")), &alice, None).await;
    assert_eq!(st, 404);
}
