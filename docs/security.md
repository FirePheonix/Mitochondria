# Security model

Weft runs other people's commands on your devices, so the whole design rests
on one question: who may make a device run something?

## Trust boundaries

```
 the Wi-Fi (untrusted: anyone on it can reach every port)
   │
   ▼
 coordinator ── the root of trust. Holds the tokens and decides what runs where.
   │   tokens: admin (everything), client (run jobs), worker (join and take jobs)
   │
   ├── worker ── trusts exactly one coordinator: the one it paired with
   │     └── job ── runs the user's code; must never see the worker's credentials
   │
   └── UIs (desktop app, dashboard, phone) ── hold a client or admin token;
         everything they display came from a remote device and is treated as hostile
```

A client token is effectively remote code execution on every device in the
network. Tokens are therefore handed out only through pairing, and pairing is
the most attacked surface.

## Rules the code enforces

| Area | Rule |
|---|---|
| Pairing | Codes live 10 minutes and are single use. Five wrong guesses burn the code; failed attempts are throttled. |
| Tokens | Stored hashed. Admins can list and revoke them; revoking disconnects a worker that uses it. |
| Devices | A device id belongs to the token that first registered it. Another token can't take it over (an admin can forget the device to reset it). |
| API | Tokens go in `Authorization: Bearer`. A `?token=` is accepted only on the event WebSocket, which browsers can't give headers. |
| Workers | Discovery (UDP beacons) is used only to pair for the first time. After that the worker is pinned to its coordinator's address. If two coordinators answer, it refuses to guess. |
| Jobs | Job ids are checked before they touch the filesystem. Jobs don't inherit the worker's `WEFT_*` settings. Git URLs and revisions can't become options, and unsafe transports are off. |
| Linux box | The download is pinned by SHA-256. Unpacking never follows a symlink out of the filesystem. |
| UIs | Every remote string is escaped. The desktop app and dashboard run under a strict Content-Security-Policy, because the desktop UI can act with the admin token. |
| Output | Each job's stored output is capped, so a worker can't fill the coordinator's disk. |

## Known gaps

- **Traffic is not encrypted.** On a shared network someone can read tokens
  and job output, and an active attacker can sit between a worker and the
  coordinator. See the next phase.
- **Jobs run as the device's user.** A job can read anything that user can,
  including the worker's saved token file. Use Docker or the Linux box for
  isolation, and share a device only with people you trust to run code on it.
- **First pairing over discovery** sends the code to whichever machine
  answered. Typing the coordinator's address avoids this.

## Next phase: encrypted, pinned connections

1. The coordinator generates a self-signed certificate on first start and keeps
   it. Its SHA-256 fingerprint is its identity.
2. Pairing codes carry the fingerprint: the desktop app shows a QR and a code
   like `123456-k3f9q2`, where the suffix is a short hash of the fingerprint.
3. Workers, the CLI and the apps connect with TLS (`wss://`, `https://`) and
   accept only that fingerprint (trust on first pairing, then pinned). This
   closes reading traffic, active interception and coordinator spoofing in one
   step.
4. Off the LAN, a relay forwards end-to-end encrypted traffic, as Lunel does,
   so the relay sees nothing.

The phone app is the hard part: React Native's `fetch` can't pin a self-signed
certificate. It needs a small native module (OkHttp with a pinned certificate)
or the connection moved into the Rust worker the app already carries.
