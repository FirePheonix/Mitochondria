//! Talks to a real coordinator over a socket, with a hand-rolled HTTP client.

use tokio::io::{AsyncReadExt, AsyncWriteExt};
use weft_coordinator::{Config, spawn_local};

/// Returns (status, lowercased headers + body).
async fn request(base: &str, method: &str, path: &str, token: Option<&str>) -> (u16, String) {
    let addr = base.trim_start_matches("http://");
    let mut s = tokio::net::TcpStream::connect(addr).await.unwrap();
    let auth = token.map(|t| format!("Authorization: Bearer {t}\r\n")).unwrap_or_default();
    let req = format!("{method} {path} HTTP/1.1\r\nHost: {addr}\r\n{auth}Connection: close\r\nContent-Length: 0\r\n\r\n");
    s.write_all(req.as_bytes()).await.unwrap();
    let mut buf = Vec::new();
    s.read_to_end(&mut buf).await.unwrap();
    let text = String::from_utf8_lossy(&buf).to_string();
    let status = text.split_whitespace().nth(1).unwrap().parse().unwrap();
    (status, text)
}

async fn local() -> (std::sync::Arc<weft_coordinator::Coordinator>, String, String) {
    let (c, url) = spawn_local(Config { admin_token: Some("admintoken".into()), ..Config::default() }).await.unwrap();
    (c, url, "admintoken".into())
}

#[tokio::test]
async fn query_tokens_only_work_on_the_event_stream() {
    let (_c, url, admin) = local().await;
    assert_eq!(request(&url, "GET", &format!("/api/cluster?token={admin}"), None).await.0, 401);
    assert_eq!(request(&url, "GET", "/api/cluster", Some(&admin)).await.0, 200);
    // Not a WebSocket upgrade, so it is rejected for that, not for auth.
    let (status, _) = request(&url, "GET", &format!("/api/events?token={admin}"), None).await;
    assert_ne!(status, 401);
    assert_eq!(request(&url, "GET", "/api/events?token=wrong", None).await.0, 401);
}

#[tokio::test]
async fn only_admins_clean() {
    let (c, url, admin) = local().await;
    let (code, _) = c.new_pairing_code(weft_proto::Role::Client);
    let client = c.pair(&code, "phone").unwrap().token;
    assert_eq!(request(&url, "POST", "/api/devices/nowhere/clean", None).await.0, 401);
    assert_eq!(request(&url, "POST", "/api/devices/nowhere/clean", Some(&client)).await.0, 403);
    // An admin gets as far as finding out there is no such device.
    assert_eq!(request(&url, "POST", "/api/devices/nowhere/clean", Some(&admin)).await.0, 404);
}

#[tokio::test]
async fn admins_list_and_revoke_tokens() {
    let (c, url, admin) = local().await;
    let (code, _) = c.new_pairing_code(weft_proto::Role::Client);
    let client = c.pair(&code, "phone").unwrap().token;

    assert_eq!(request(&url, "GET", "/api/tokens", Some(&client)).await.0, 403);
    let (status, body) = request(&url, "GET", "/api/tokens", Some(&admin)).await;
    assert_eq!(status, 200);
    assert!(body.contains("\"name\":\"phone\"") && !body.contains(&client));
    let id = c.list_tokens()[0].id.clone();

    assert_eq!(request(&url, "DELETE", "/api/tokens/deadbeef", Some(&admin)).await.0, 404);
    assert_eq!(request(&url, "DELETE", &format!("/api/tokens/{id}"), Some(&admin)).await.0, 200);
    assert_eq!(request(&url, "GET", "/api/cluster", Some(&client)).await.0, 401);
}

#[tokio::test]
async fn dashboard_serves_the_shared_scripts_under_the_csp() {
    let (_c, url, _admin) = local().await;
    for (path, kind) in [
        ("/shared/loom.js", "text/javascript"),
        ("/shared/agent-events.js", "text/javascript"),
        ("/shared/ansi.js", "text/javascript"),
        ("/shared/loom.css", "text/css"),
    ] {
        let (status, res) = request(&url, "GET", path, None).await;
        let res = res.to_lowercase();
        assert_eq!(status, 200, "{path}");
        assert!(res.contains(&format!("content-type: {kind}")), "{path}");
        assert!(res.contains("x-content-type-options: nosniff"), "{path}");
    }
    assert_eq!(request(&url, "GET", "/shared/nope.js", None).await.0, 404);
    assert_eq!(request(&url, "GET", "/shared/..%2FCargo.toml", None).await.0, 404);
}

#[tokio::test]
async fn responses_carry_security_headers() {
    let (_c, url, admin) = local().await;
    let (_, page) = request(&url, "GET", "/", None).await;
    let page = page.to_lowercase();
    assert!(page.contains("x-content-type-options: nosniff"));
    assert!(page.contains("referrer-policy: no-referrer"));
    assert!(page.contains("content-security-policy: default-src 'self'"));
    let (_, api) = request(&url, "GET", "/api/cluster", Some(&admin)).await;
    let api = api.to_lowercase();
    assert!(api.contains("x-content-type-options: nosniff") && api.contains("referrer-policy: no-referrer"));
    let (_, js) = request(&url, "GET", "/app.js", None).await;
    assert!(js.to_lowercase().contains("x-content-type-options: nosniff"));
}

#[tokio::test]
async fn only_admins_change_shares() {
    let (c, url, admin) = local().await;
    let (code, _) = c.new_pairing_code(weft_proto::Role::Client);
    let client = c.pair(&code, "phone").unwrap().token;
    assert_eq!(request(&url, "PUT", "/api/devices/any/share", None).await.0, 401);
    assert_eq!(request(&url, "PUT", "/api/devices/any/share", Some(&client)).await.0, 403);
    // An admin gets past the gate (this body is empty, so the request is rejected for that instead).
    let status = request(&url, "PUT", "/api/devices/any/share", Some(&admin)).await.0;
    assert!(status != 401 && status != 403, "{status}");
}
