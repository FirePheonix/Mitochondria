# Validation

## Verified so far

Everything below ran on one Windows 11 machine (12 cores, 16 GB), using real binaries and real sockets.

**Automated (`cargo test --workspace`, 36 tests)**

| Area | Test | What it shows |
|---|---|---|
| Placement | `spreads_jobs_by_free_memory_and_queues_when_full` | 3 devices (1.2 GB, 1.2 GB, 0.5 GB). Five 500 MB jobs split 2/2/1, the sixth waits with a reason, a 5 GB job is explained as too large, and the waiting job runs once room frees up |
| Scheduler | `scheduler::tests::*` | Worst-fit spreading, live vs committed memory, ramp-up accounting, CPU and job limits, battery, platform, tag and agent constraints, reason wording |
| Isolation | `runs_a_shell_job_in_an_isolated_workspace` | Each job runs in its own `workspaces/<job-id>` directory with `MITO_*` variables; exit codes propagate |
| Limits | `enforces_memory_limits_timeouts_and_cancellation` | A job growing to 400 MB is killed at its 150 MB limit (peak recorded); a timeout fires; cancel stops a running tree; capacity is released |
| Reconnection | `survives_a_network_drop_and_reattaches_running_jobs` | The connection drops mid-job, the job keeps running, the worker reconnects by itself, the job is re-attached and finishes as attempt 1 with its output intact |
| Recovery | `reruns_jobs_elsewhere_when_a_device_stays_gone` | A device stays gone past the grace period, its job re-runs on another device (attempt 2), and the returning device is told to drop its stale copy |
| Android policy | `respects_battery_policy_and_placement` | A simulated phone at 10% battery takes no work; unpinned work goes elsewhere; Android-pinned work waits with a reason |
| Agents | `runs_coding_agents_with_their_cli_conventions` | An agent job runs `claude -p <extra args> <prompt>` on the device that has the agent; an unknown agent waits with a reason |
| Security | `pairs_with_a_code_and_refuses_bad_tokens`, `api::*` | Pairing codes are single use; bad tokens are refused for both workers and the API; every endpoint except health, pairing and the dashboard requires auth |
| Events | `job_lifecycle_over_rest_and_events` | REST submit, list, cancel and logs, and the per-job WebSocket event stream |

**Manual, on a five-device local network** (`scripts/local-cluster.ps1`)

- Six concurrent 700 MB jobs spread across four devices; an Android-pinned job ran on the simulated Pixel.
- **Hard kill of a worker process mid-job** (`Stop-Process -Force`). Its child process was reaped by the Job Object (0 orphans). The job went `orphaned`, then after the 15 s grace re-ran on another device as attempt 2.
- **Coordinator restart** with 4 jobs running. The jobs were re-attached from SQLite when the workers reconnected; history survived.
- **MCP over stdio.** `initialize`, then `mito_devices`, then `mito_run`. The command ran on the device with the most room and its output came back to the caller.
- **The real Claude Code CLI as a job** (`cargo test -- --ignored real_claude_code_agent`). It was placed, started and monitored (peak 323 MB), and its stdout/stderr and exit code came back. On this machine the run itself failed with "Credit balance is too low", because `~/.claude/settings.json` sets an `ANTHROPIC_API_KEY` that overrides the claude.ai login. That is an account matter, not a Mitochondria one.
- **The dashboard**, checked with headless screenshots of the devices view, the jobs view with a live output stream, and the pending-reason wording.
- **Pairing** with `mito-worker --pair <code> --pair-only` against the live coordinator.
- **Cross-target compile.** The worker type-checks for `aarch64-linux-android`, `x86_64-unknown-linux-gnu` and `aarch64-apple-darwin` with no warnings.
- **Mobile.** `tsc` is clean, `expo export --platform android` bundles, and `expo-doctor` passes 18/18.

## Not verified yet (needs your hardware)

- Running on **Arch Linux** itself. CI covers Ubuntu, and the Linux-only code paths (`PDEATHSIG`, process groups, `/sys` battery) have only been type-checked here.
- A **real Android phone** in Termux: native build, wake lock, foreground notification, Termux:Boot, real battery readings, and behaviour under Doze.
- A **second physical laptop** over Wi-Fi: UDP discovery across real machines (Windows Firewall or `ufw` may block port 47070), and Tailscale.
- The **Docker backend**. Docker isn't installed on the build machine; only the command construction is unit-tested.
- The **phone app on a device** (Expo Go or a dev build).

## Runbook: Arch desktop + Android phone + second laptop

1. **Arch (coordinator and worker)**
   ```sh
   cargo build --release
   ./target/release/mito-coordinator             # note the token and pairing code
   ./target/release/mito-worker --pair <code>    # finds the coordinator over the LAN beacon
   sudo ufw allow 7070/tcp; sudo ufw allow 47070/udp   # if a firewall is on
   ```
2. **Laptop**: `mito-worker --pair <new code>`, with no address if it's on the same Wi-Fi; otherwise `--coordinator <arch-ip>:7070`. Check that `mito status` shows both machines.
3. **Phone**: `bash packaging/termux/install.sh --coordinator <arch-ip>:7070 --pair <code>`. Check:
   - the phone shows `android` with real battery in `mito status`;
   - `mito run --platform android "uname -a && cat /proc/meminfo | head -3"` works;
   - with the screen off for 10 minutes, the device stays online (wake lock) and jobs keep running;
   - unplugged below 30%, the phone shows `paused` and new work goes elsewhere.
4. **Spreading**: `for i in $(seq 8); do mito run --detach --mem 1500 -- mito-worker stress --mb 1200 --secs 120; done`. Then `mito status` and the dashboard should show the jobs split by free memory, with none on the phone if its schedulable memory is too small.
5. **Concurrent agents**: `mito agent claude "…" --repo <url> --detach` three times, plus `mito agent codex …`. Follow each with `mito logs <id> -f`.
6. **Failure**: during step 4, turn the laptop's Wi-Fi off for 10 s. Its jobs show `orphaned`, then `running` again. Turn it off for longer than 30 s and they re-run on the Arch box. Kill the worker with `kill -9`: no `stress` processes should survive on the laptop.
7. **Limits**: `mito run --max-mem 300 -- mito-worker stress --mb 1000 --ramp-secs 5` should end `memory_exceeded`.
8. **MCP**: `claude mcp add mito -- mito mcp`, then ask Claude Code to "run the test suite on whichever of my devices has the most free memory".

## Design decisions and known gaps

- **WebSocket + JSON instead of gRPC.** The worker protocol is one long-lived WebSocket per device carrying serde-tagged JSON, and the client API is REST plus a WebSocket event stream. That keeps the worker free of `protoc` and C dependencies (it builds natively in Termux in one command), and lets the dashboard and phone app use the same API with no generated code. The protocol types live in one crate (`mito-proto`), so a gRPC transport could be added next to it later without touching the scheduler or the workers' backends.
- **No TLS in-process.** Use Tailscale/WireGuard between networks.
- **Terminal streaming is output-only.** There's no interactive PTY or stdin yet.
- **No kernel memory limits.** Memory limits are enforced by sampling the job's process tree every second. Kernel-enforced limits (cgroups v2 on Linux, Job Object memory limits on Windows) would be tighter.
- **No result files.** Results are the job's output and exit code. Files the job writes stay in its workspace on the device.
- **The desktop dashboard is the coordinator's web UI.** It could be wrapped in Tauri, the way SwiftDL is, for a native window and tray.
