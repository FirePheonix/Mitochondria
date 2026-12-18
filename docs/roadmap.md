# Roadmap

Mitochondria's promise: install one app on each device you own, choose how much of it to share, and your agents and jobs run wherever there's room, across your Wi-Fi or across networks, safely.

## Now (in progress)

| Feature | Why it's core |
|---|---|
| ~~**Pause / resume a job on any device**~~ (done) | Free a laptop's CPU for a meeting without losing an agent's progress. Uses SIGSTOP/SIGCONT on Linux, macOS and Android, thread suspension on Windows, and `docker pause`. |
| ~~**Token roles** (admin, client, worker)~~ (done) | A phone's worker token must not be able to submit jobs to your desktop. Today every token can do everything. |
| **Pinned coordinator** | After pairing, a worker remembers its coordinator and never re-discovers it on the LAN, where anyone on the Wi-Fi could answer. |
| **Pairing brute-force protection** | Rate-limit failed codes. |
| **Revoke a device** | Lost phone: one click and its token stops working and it disconnects. |
| **"Allow this device to join?"** | Joining without typing codes; the owner approves on any device. |
| **Invite keys for other networks** | One string with address, key and certificate fingerprint, for a laptop on another Wi-Fi. |
| **Failure testing** | Flapping links, worker killed (`kill -9`), coordinator restart mid-job, duplicate and out-of-order messages. |
| **Desktop app** (Tauri) | Built (`desktop/`): runs the worker in-process, hosts or joins a network with one code, tray with pause, sharing sliders, start at sign-in, jobs and devices views. Still to do: notifications, auto-update, signed installers. |

## Next

- **TLS with certificate pinning** between workers and coordinator (self-signed certificate, fingerprint in the invite), so traffic between networks is encrypted without Tailscale.
- **Release builds on CI**:
  - Linux x86_64/arm64 (static musl), macOS universal, Windows x64, Android arm64 (Termux);
  - Tauri installers (.msi, .dmg, .AppImage/.deb);
  - an Android APK of the phone app.
- **iPhone app**: control only (iOS allows no background compute), built with EAS; needs an Apple developer account.
- **Interactive terminals** (portable-pty + xterm.js) and stdin for agents that ask questions.
- ~~**Job changes**~~ (done): `mito diff` / `mito apply`, the dashboard diff and `mito_diff` bring back what a job in a git workspace changed.
- **Result files**: download a job's workspace or chosen artifacts.
- **Agent sessions**: notifications when an agent finishes or needs input; follow-up prompts in the same workspace.
- **Scheduled jobs and agents** (cron, every, at): run a job or agent on a chosen device later or on a repeat, with agents able to schedule follow-ups through MCP. Plan in [scheduling.md](scheduling.md).
- **Scheduling by idleness**: share only when the device is idle or on a charger, and on a schedule ("nights only").
- **Phone worker without Termux**: WebAssembly jobs in a foreground service.

## Later

- iroh transport (QUIC, hole punching, relays) in place of direct TCP.
- Sandboxed backends: sandbox-runtime for agents, microsandbox VMs.
- Teams: several users, per-device permissions, audit log.
