//! The coordinator's HTTP + WebSocket API, exercised over the network.

use futures_util::StreamExt;
use serde_json::{Value, json};
use mito_coordinator::{Config, spawn_local};

const TOKEN: &str = "api-test-token-0123456789";

async fn start() -> (std::sync::Arc<mito_coordinator::Coordinator>, String) {
    spawn_local(Config { admin_token: Some(TOKEN.into()), ..Config::default() }).await.unwrap()
}

#[tokio::test]
async fn requires_a_token_except_for_health_and_pairing() {
    let (_c, url) = start().await;
    let http = reqwest::Client::new();

    let health: Value = http.get(format!("{url}/api/health")).send().await.unwrap().json().await.unwrap();
    assert_eq!(health["ok"], true);

    for path in ["/api/devices", "/api/jobs", "/api/cluster"] {
        let r = http.get(format!("{url}{path}")).send().await.unwrap();
        assert_eq!(r.status(), 401, "{path}");
        let r = http.get(format!("{url}{path}")).bearer_auth("nope").send().await.unwrap();
        assert_eq!(r.status(), 401, "{path}");
        let r = http.get(format!("{url}{path}")).bearer_auth(TOKEN).send().await.unwrap();
        assert_eq!(r.status(), 200, "{path}");
    }
    // Query-string tokens work only for the event WebSocket (browsers can't set
    // headers there); anywhere else they'd end up in logs and history.
    let r = http.get(format!("{url}/api/devices?token={TOKEN}")).send().await.unwrap();
    assert_eq!(r.status(), 401);
    // The dashboard itself is public; it asks for a token.
    let page = http.get(format!("{url}/")).send().await.unwrap().text().await.unwrap();
    assert!(page.contains("<title>Mitochondria</title>"));
}

#[tokio::test]
async fn pairing_codes_mint_working_single_use_tokens() {
    let (_c, url) = start().await;
    let http = reqwest::Client::new();
    let code: Value = http.post(format!("{url}/api/pair/code")).bearer_auth(TOKEN).send().await.unwrap().json().await.unwrap();
    let code = code["code"].as_str().unwrap().to_string();
    assert_eq!(code.len(), 6);

    let r = http.post(format!("{url}/api/pair")).json(&json!({ "code": "000000x" })).send().await.unwrap();
    assert_eq!(r.status(), 403);
    // A wrong guess throttles every attempt for a moment, the right one included.
    let r = http.post(format!("{url}/api/pair")).json(&json!({ "code": code })).send().await.unwrap();
    assert_eq!(r.status(), 403);
    tokio::time::sleep(std::time::Duration::from_millis(1_100)).await;
    let r: Value = http.post(format!("{url}/api/pair")).json(&json!({ "code": code, "client_name": "phone" })).send().await.unwrap().json().await.unwrap();
    let token = r["token"].as_str().unwrap();
    let r = http.get(format!("{url}/api/cluster")).bearer_auth(token).send().await.unwrap();
    assert_eq!(r.status(), 200);
    let again = http.post(format!("{url}/api/pair")).json(&json!({ "code": code })).send().await.unwrap();
    assert_eq!(again.status(), 403);
}

#[tokio::test]
async fn job_lifecycle_over_rest_and_events() {
    let (_c, url) = start().await;
    let http = reqwest::Client::new();

    // Subscribe to this job's events before acting on it.
    let bad = http.post(format!("{url}/api/jobs")).bearer_auth(TOKEN).json(&json!({ "kind": { "type": "shell", "script": "  " } })).send().await.unwrap();
    assert_eq!(bad.status(), 400);

    let job: Value = http
        .post(format!("{url}/api/agents"))
        .bearer_auth(TOKEN)
        .json(&json!({ "agent": "claude", "prompt": "hello" }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let id = job["id"].as_str().unwrap().to_string();
    assert_eq!(job["state"], "queued");
    assert_eq!(job["spec"]["kind"]["type"], "agent");
    assert_eq!(job["spec"]["resources"]["mem_mb"], 768);

    let ws_url = format!("{}/api/events?job={id}&token={TOKEN}", url.replacen("http", "ws", 1));
    let (mut ws, _) = tokio_tungstenite::connect_async(ws_url.as_str()).await.unwrap();

    // No devices: it waits and says so.
    tokio::time::sleep(std::time::Duration::from_millis(1200)).await;
    let j: Value = http.get(format!("{url}/api/jobs/{id}")).bearer_auth(TOKEN).send().await.unwrap().json().await.unwrap();
    assert_eq!(j["pending_reason"], "no devices online");

    let cancelled: Value = http.post(format!("{url}/api/jobs/{id}/cancel")).bearer_auth(TOKEN).send().await.unwrap().json().await.unwrap();
    assert_eq!(cancelled["state"], "cancelled");

    // The cancellation arrives on the event stream.
    let ev = tokio::time::timeout(std::time::Duration::from_secs(5), async {
        loop {
            if let Some(Ok(tokio_tungstenite::tungstenite::Message::Text(t))) = ws.next().await {
                let v: Value = serde_json::from_str(&t).unwrap();
                if v["type"] == "job" && v["job"]["state"] == "cancelled" {
                    return v;
                }
            }
        }
    })
    .await
    .expect("cancel event");
    assert_eq!(ev["job"]["id"], id.as_str());

    let list: Vec<Value> = http.get(format!("{url}/api/jobs?state=cancelled")).bearer_auth(TOKEN).send().await.unwrap().json().await.unwrap();
    assert_eq!(list.len(), 1);
    let r = http.get(format!("{url}/api/jobs?state=bogus")).bearer_auth(TOKEN).send().await.unwrap();
    assert_eq!(r.status(), 400);
    let r = http.get(format!("{url}/api/jobs/nope/logs")).bearer_auth(TOKEN).send().await.unwrap();
    assert_eq!(r.status(), 404);
}

async fn mint(http: &reqwest::Client, url: &str, role: &str) -> String {
    let code: Value = http
        .post(format!("{url}/api/pair/code"))
        .bearer_auth(TOKEN)
        .json(&json!({ "role": role }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let r: Value = http
        .post(format!("{url}/api/pair"))
        .json(&json!({ "code": code["code"], "client_name": role }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(r["role"], role);
    r["token"].as_str().unwrap().to_string()
}

#[tokio::test]
async fn roles_limit_what_a_token_can_do() {
    let (_c, url) = start().await;
    let http = reqwest::Client::new();
    let client = mint(&http, &url, "client").await;
    let worker = mint(&http, &url, "worker").await;
    let status = |req: reqwest::RequestBuilder| async move { req.send().await.unwrap().status().as_u16() };

    // A client can use jobs and read, but not manage devices or hand out access.
    assert_eq!(status(http.get(format!("{url}/api/cluster")).bearer_auth(&client)).await, 200);
    assert_eq!(status(http.get(format!("{url}/api/jobs")).bearer_auth(&client)).await, 200);
    assert_eq!(status(http.post(format!("{url}/api/pair/code")).bearer_auth(&client)).await, 403);
    assert_eq!(status(http.post(format!("{url}/api/devices/x/drain")).bearer_auth(&client).json(&json!({ "drain": true }))).await, 403);
    assert_eq!(status(http.delete(format!("{url}/api/devices/x")).bearer_auth(&client)).await, 403);

    // A worker token cannot use the API at all.
    assert_eq!(status(http.get(format!("{url}/api/cluster")).bearer_auth(&worker)).await, 403);
    assert_eq!(status(http.post(format!("{url}/api/jobs")).bearer_auth(&worker).json(&json!({}))).await, 403);

    // Admin still can; unknown roles are rejected.
    assert_eq!(status(http.post(format!("{url}/api/pair/code")).bearer_auth(TOKEN)).await, 200);
    assert_eq!(status(http.post(format!("{url}/api/pair/code")).bearer_auth(TOKEN).json(&json!({ "role": "root" }))).await, 400);
}

#[tokio::test]
async fn desktop_app_codes_give_a_client_and_a_worker_token() {
    let (c, url) = start().await;
    let http = reqwest::Client::new();
    let code: Value = http
        .post(format!("{url}/api/pair/code"))
        .bearer_auth(TOKEN)
        .json(&json!({ "role": "client", "with_worker": true }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let r: Value = http
        .post(format!("{url}/api/pair"))
        .json(&json!({ "code": code["code"], "client_name": "laptop" }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(c.token_role(r["token"].as_str().unwrap()), Some(mito_proto::Role::Client));
    assert_eq!(c.token_role(r["worker_token"].as_str().unwrap()), Some(mito_proto::Role::Worker));
}
