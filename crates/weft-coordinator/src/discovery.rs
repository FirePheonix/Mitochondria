//! Zero-config LAN discovery: the coordinator broadcasts a tiny UDP beacon
//! every couple of seconds so workers on the same Wi-Fi can find it without
//! being told an address. Off-LAN (e.g. over Tailscale) workers are given the
//! address explicitly; broadcasts do not cross networks.
//!
//! Beacon: `WEFT1 <http-port> <coordinator-name>`. It carries no secrets:
//! a worker still needs a token or a pairing code to join.

use std::net::{Ipv4Addr, SocketAddr};
use std::time::Duration;

use tokio::net::UdpSocket;
use tracing::{debug, info};
use weft_proto::{DISCOVERY_MAGIC, DISCOVERY_PORT};

pub fn beacon(http_port: u16, name: &str) -> String {
    format!("{DISCOVERY_MAGIC} {http_port} {}", name.replace(char::is_whitespace, "-"))
}

/// Parse a beacon; returns (http port, coordinator name).
pub fn parse_beacon(data: &[u8]) -> Option<(u16, String)> {
    let text = std::str::from_utf8(data).ok()?;
    let mut parts = text.split_whitespace();
    if parts.next()? != DISCOVERY_MAGIC {
        return None;
    }
    let port = parts.next()?.parse().ok()?;
    Some((port, parts.next().unwrap_or("weft").to_string()))
}

pub async fn announce(http_port: u16, name: String) {
    let sock = match UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0)).await {
        Ok(s) => s,
        Err(e) => {
            info!(error = %e, "LAN discovery disabled: cannot open a UDP socket");
            return;
        }
    };
    if let Err(e) = sock.set_broadcast(true) {
        info!(error = %e, "LAN discovery disabled: broadcast not permitted");
        return;
    }
    let msg = beacon(http_port, &name);
    let dest = SocketAddr::from((Ipv4Addr::BROADCAST, DISCOVERY_PORT));
    info!(port = DISCOVERY_PORT, "announcing on the LAN for worker discovery");
    loop {
        if let Err(e) = sock.send_to(msg.as_bytes(), dest).await {
            debug!(error = %e, "beacon send failed");
        }
        tokio::time::sleep(Duration::from_secs(2)).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn beacon_roundtrip() {
        let b = beacon(7070, "arch box");
        assert_eq!(parse_beacon(b.as_bytes()), Some((7070, "arch-box".into())));
        assert_eq!(parse_beacon(b"HELLO 1 x"), None);
        assert_eq!(parse_beacon(b"WEFT1 notaport"), None);
    }
}
