//! Addresses, pairing and LAN discovery.

use std::net::{Ipv4Addr, SocketAddr};
use std::time::Duration;

use anyhow::{Context, Result, bail};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpStream, UdpSocket};
use weft_proto::{DEFAULT_PORT, DISCOVERY_MAGIC, DISCOVERY_PORT, PairRequest, PairResponse};

/// Normalise `ws://host:port/…`, `http://host:port`, `host:port` or `host`
/// to `host:port`.
pub fn base_addr(s: &str) -> String {
    let s = s.trim();
    let s = ["ws://", "wss://", "http://", "https://"].iter().find_map(|p| s.strip_prefix(p)).unwrap_or(s);
    let host = s.split('/').next().unwrap_or(s);
    let has_port = if let Some(rest) = host.strip_prefix('[') {
        rest.contains("]:")
    } else {
        host.contains(':')
    };
    if has_port { host.to_string() } else { format!("{host}:{DEFAULT_PORT}") }
}

pub fn worker_url(addr: &str) -> String {
    format!("ws://{}/ws/worker", base_addr(addr))
}

/// Trade a pairing code for a token (`POST /api/pair`), over plain HTTP/1.1
/// so the worker stays small enough to build anywhere, Termux included.
pub async fn pair(addr: &str, code: &str, name: &str) -> Result<String> {
    let addr = base_addr(addr);
    let body = serde_json::to_string(&PairRequest { code: code.to_string(), client_name: Some(name.to_string()) })?;
    let req = format!(
        "POST /api/pair HTTP/1.1\r\nHost: {addr}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let mut stream = tokio::time::timeout(Duration::from_secs(10), TcpStream::connect(&addr))
        .await
        .context("timed out connecting")?
        .with_context(|| format!("cannot reach the coordinator at {addr}"))?;
    stream.write_all(req.as_bytes()).await?;
    let mut resp = Vec::new();
    tokio::time::timeout(Duration::from_secs(10), stream.read_to_end(&mut resp)).await.context("timed out")??;
    let text = String::from_utf8_lossy(&resp);
    let (head, body) = text.split_once("\r\n\r\n").context("malformed response")?;
    let status = head.split_whitespace().nth(1).unwrap_or("");
    if status != "200" {
        bail!("pairing refused ({status}): {}", body.trim());
    }
    Ok(serde_json::from_str::<PairResponse>(body.trim())?.token)
}

/// Wait up to `wait` for a coordinator beacon on the LAN; returns `ip:port`.
pub async fn discover(wait: Duration) -> Result<Option<String>> {
    let sock = socket2::Socket::new(socket2::Domain::IPV4, socket2::Type::DGRAM, Some(socket2::Protocol::UDP))?;
    sock.set_reuse_address(true)?;
    #[cfg(all(unix, not(target_os = "solaris")))]
    let _ = sock.set_reuse_port(true);
    sock.set_nonblocking(true)?;
    sock.bind(&SocketAddr::from((Ipv4Addr::UNSPECIFIED, DISCOVERY_PORT)).into())?;
    let sock = UdpSocket::from_std(sock.into())?;
    let mut buf = [0u8; 256];
    let found = tokio::time::timeout(wait, async {
        loop {
            let Ok((n, from)) = sock.recv_from(&mut buf).await else { continue };
            let text = String::from_utf8_lossy(&buf[..n]);
            let mut parts = text.split_whitespace();
            if parts.next() != Some(DISCOVERY_MAGIC) {
                continue;
            }
            if let Some(port) = parts.next().and_then(|p| p.parse::<u16>().ok()) {
                return format!("{}:{port}", from.ip());
            }
        }
    })
    .await
    .ok();
    Ok(found)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalises_addresses() {
        assert_eq!(base_addr("ws://10.0.0.2:7070/ws/worker"), "10.0.0.2:7070");
        assert_eq!(base_addr("http://box:9000"), "box:9000");
        assert_eq!(base_addr("box"), "box:7070");
        assert_eq!(base_addr("[::1]:8080"), "[::1]:8080");
        assert_eq!(base_addr("[::1]"), "[::1]:7070");
        assert_eq!(worker_url("100.64.0.3"), "ws://100.64.0.3:7070/ws/worker");
    }
}
