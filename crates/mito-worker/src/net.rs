//! Addresses, pairing and LAN discovery.

use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::time::Duration;

use anyhow::{Context, Result, bail};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpStream, UdpSocket};
use mito_proto::{DEFAULT_PORT, DISCOVERY_MAGIC, DISCOVERY_PORT, PairRequest, PairResponse};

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

/// Wait the full `wait` for coordinator beacons on the LAN; returns `ip:port`.
/// Beacons from more than one host are an error: the user must choose.
pub async fn discover(wait: Duration) -> Result<Option<String>> {
    let sock = socket2::Socket::new(socket2::Domain::IPV4, socket2::Type::DGRAM, Some(socket2::Protocol::UDP))?;
    sock.set_reuse_address(true)?;
    #[cfg(all(unix, not(target_os = "solaris")))]
    let _ = sock.set_reuse_port(true);
    sock.set_nonblocking(true)?;
    sock.bind(&SocketAddr::from((Ipv4Addr::UNSPECIFIED, DISCOVERY_PORT)).into())?;
    let sock = UdpSocket::from_std(sock.into())?;
    let mut buf = [0u8; 256];
    let mut heard: Vec<(IpAddr, u16)> = Vec::new();
    let _ = tokio::time::timeout(wait, async {
        loop {
            let Ok((n, from)) = sock.recv_from(&mut buf).await else { continue };
            if let Some(port) = parse_beacon(&String::from_utf8_lossy(&buf[..n])) {
                heard.push((from.ip(), port));
            }
        }
    })
    .await;
    pick_beacon(&heard)
}

fn parse_beacon(text: &str) -> Option<u16> {
    let mut parts = text.split_whitespace();
    if parts.next() != Some(DISCOVERY_MAGIC) {
        return None;
    }
    parts.next().and_then(|p| p.parse::<u16>().ok())
}

/// The one coordinator heard, or an error if several hosts answered.
fn pick_beacon(heard: &[(IpAddr, u16)]) -> Result<Option<String>> {
    let mut hosts: Vec<IpAddr> = Vec::new();
    for (ip, _) in heard {
        if !hosts.contains(ip) {
            hosts.push(*ip);
        }
    }
    match hosts.len() {
        0 => Ok(None),
        1 => Ok(Some(format!("{}:{}", heard[0].0, heard[0].1))),
        _ => {
            let list: Vec<String> = hosts.iter().map(|h| h.to_string()).collect();
            bail!("several hosts answered as coordinators ({}); pass --coordinator <host:port> to choose", list.join(", "))
        }
    }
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

    #[test]
    fn beacons() {
        assert_eq!(parse_beacon("MITO1 7070 home"), Some(7070));
        assert_eq!(parse_beacon("NOPE 7070"), None);
        assert_eq!(parse_beacon("MITO1 x"), None);
        let a: IpAddr = "10.0.0.2".parse().unwrap();
        let b: IpAddr = "10.0.0.9".parse().unwrap();
        assert_eq!(pick_beacon(&[]).unwrap(), None);
        assert_eq!(pick_beacon(&[(a, 7070), (a, 7070)]).unwrap(), Some("10.0.0.2:7070".into()));
        let e = pick_beacon(&[(a, 7070), (b, 7070)]).unwrap_err().to_string();
        assert!(e.contains("10.0.0.2") && e.contains("10.0.0.9") && e.contains("--coordinator"));
    }
}
