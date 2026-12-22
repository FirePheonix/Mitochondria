# Mitochondria

Mitochondria turns the devices you own (Linux and Windows desktops, MacBooks, Android phones) into one execution network for your coding agents and commands. Each device runs a small Rust worker. A coordinator places each job on the device with the most free memory, streams its output back, and moves it to another device if its machine disappears.

It does **not** pool RAM across machines; no system can make 16 GB here and 8 GB there into one 24 GB address space. Every job is an independent process on exactly one device. What Mitochondria does is spread those processes so that no single machine gets squeezed while others sit idle. Five Claude Code sessions on one laptop would swap; spread across the laptop, the desktop and a phone, each gets real memory.

```
                ┌──────────────── coordinator (Rust · Tokio · axum · SQLite) ────────────────┐
  you ── CLI ───┤ REST API   live events (WS)   scheduler   job store   pairing   dashboard    │
  agents ─ MCP ─┤                                                                            │
  phone ── app ─┘                       worker protocol (WebSocket, JSON)                    │
                └──────┬──────────────────────┬──────────────────────┬──────────────────────┘
                       │                      │                      │
              worker: Arch desktop    worker: Windows laptop   worker: Android (Termux)
              process · docker        process (Job Objects)    process, battery-aware
```

| Crate / dir | What it is |
|---|---|
| `crates/mito-proto` | The shared protocol: device info, telemetry, job specs, worker/coordinator messages, agent table |
| `crates/mito-coordinator` | Registry, scheduler, job lifecycle, SQLite store, HTTP API, event stream, worker endpoint, LAN beacon, dashboard |
| `crates/mito-worker` | The per-device agent: telemetry, platform backends, executor, reconnecting session, `stress` workload |
| `crates/mito-cli` | `mito`: run jobs, spawn agents, follow logs, and `mito mcp` (MCP server for agents) |
| `crates/mito-runtime` | What a desktop install runs: an in-process worker, optionally the coordinator, the standby, saved settings |
| `crates/mito-daemon` | `mitod`: the background service, with a local control API for the desktop app |
| `desktop/` | Electron desktop app |
| `dashboard/` | Web dashboard served by the coordinator (no build step) |
| `mobile/` | React Native / Expo app |
| `packaging/` | systemd, launchd, Windows Scheduled Task, Termux installer |
| `scripts/` | Local multi-device test network |

## Download

Get the newest build from [Releases](https://github.com/FirePheonix/agent-distib-compute/releases/latest):

| Device | File |
|---|---|
| Windows | Desktop app: `Mitochondria-*-win-x64.exe` |
| macOS (Apple Silicon) | Desktop app: `Mitochondria-*-mac-arm64.dmg` |
| Linux | Desktop app: `Mitochondria-*-linux-x86_64.AppImage` or `.deb` |
| Android | App: [`mito-android.apk`](https://github.com/FirePheonix/agent-distib-compute/releases/latest/download/mito-android.apk) · Termux: [`mito-android-arm64.tar.gz`](https://github.com/FirePheonix/agent-distib-compute/releases/latest/download/mito-android-arm64.tar.gz) |
| Command line | [`mito-linux-x86_64.tar.gz`](https://github.com/FirePheonix/agent-distib-compute/releases/latest/download/mito-linux-x86_64.tar.gz), [`mito-windows-x86_64.zip`](https://github.com/FirePheonix/agent-distib-compute/releases/latest/download/mito-windows-x86_64.zip), [`mito-macos-arm64.tar.gz`](https://github.com/FirePheonix/agent-distib-compute/releases/latest/download/mito-macos-arm64.tar.gz) |

In the desktop app, one computer chooses **Start a network here** and the others choose **Join a network** with a code from **Add a device**. The installers aren't code-signed yet, so Windows SmartScreen and macOS Gatekeeper will warn the first time you open them.

To publish a release, push a tag: `git tag v0.2.0 && git push origin v0.2.0`. A tag like `v0.2.0-rc1` becomes a prerelease.

## Quick start (one Linux machine)

```sh
cargo build --release
./target/release/mito-coordinator            # prints the dashboard URL, admin token and a pairing code
./target/release/mito-worker --pair 123456   # on the same LAN it finds the coordinator by itself
```

Or boot a whole simulated network: the real machine plus a 32 GB workstation, an 8 GB laptop, a Pixel and a low-battery phone, each a separate worker process with its own limits:

```sh
scripts/local-cluster.sh                      # Windows: scripts\local-cluster.ps1
cargo run -q -p mito -- login --url localhost:7070 --token local-dev-token-change-me
cargo run -q -p mito -- status
```

```
# (from a run on Windows; device names shortened)
5 of 5 devices online · 48 cores · 18.6G free of 66.7G · 0M reserved by jobs

DEVICE           STATE    OS         CPU MEMORY FREE/TOTAL SCHEDULABLE  JOBS BATTERY  AGENTS
desktop          online   windows      12        3.9G/15.7G        2.0G     0 -        claude,codex,opencode
sim-laptop       online   windows       8         4.0G/8.0G        3.0G     0 -        claude,codex,opencode
sim-old-phone    paused   android      4         3.0G/3.0G        1.5G     0 14%      claude,codex,opencode
                 └ battery 14% below 20%
...
```

Open the dashboard at `http://localhost:7070/`, then paste the admin token, which `mito-coordinator --print-admin-token` prints. The coordinator no longer writes the token to its log.

## Running work

```sh
mito run "cargo test --release"                       # shell command, placed automatically
mito run --mem 4096 --timeout 1800 -- make -j8        # reserve 4 GB, kill after 30 min
mito run --platform android "uname -a"                # only on a phone
mito run --repo https://github.com/you/app.git --max-mem 2048 "npm ci && npm test"

mito agent claude "fix the flaky test in src/net.rs" --repo https://github.com/you/app.git
mito agent codex "add a --json flag to the CLI" --device desktop --detach
mito jobs
mito logs <id> -f
mito cancel <id>
mito drain laptop          # finish running jobs, take no new ones
mito pair-code             # code for a new device or the phone app
```

Every job gets a fresh workspace directory (or a fresh clone of `--repo`), its own environment variables (`MITO_JOB_ID`, `MITO_WORKSPACE`), and runs as an independent process tree that is killed as a unit on cancel, timeout or memory limit.

### Coding agents

Workers detect `claude`, `codex`, `opencode`, `gemini` and `aider` on their PATH and advertise them. The scheduler only places an agent job on a device that has that agent. Each agent runs non-interactively with its own conventions (`claude -p`, `codex exec`, `opencode run`, and so on; see `crates/mito-proto/src/agents.rs`). Any other CLI works too: register it with `mito-worker --agent mytool=/path/to/mytool`.

Agents use the device's own login and config. To keep a stray environment variable from overriding an agent's login, pass `--unset-env NAME`.

### Getting the changes back

When a job runs in a cloned repository (`--repo`), the worker records what it changed: edits, new and deleted files, and anything the agent committed, as one patch against the commit it was cloned from. Files the repository's `.gitignore` excludes are left out. The job's log ends with a line like `changes: 3 files changed, +40 -7`.

```sh
mito diff <id>            # the patch
mito diff <id> --stat     # just the files
mito apply <id>           # apply it to the repository you're in (3-way merge if it doesn't apply cleanly)
mito apply <id> --check   # would it apply?
```

The dashboard shows the same diff on the job's page, and agents get it through the `mito_diff` MCP tool. An agent job that exits 0 having changed nothing gets a note in its log, because a headless agent denied permission to edit usually still reports success. The worker computes the diff with its own private git repository outside the workspace, so a job can't make git run commands on the host through its `.git/config`. Patches over 4 MB are summarised but not kept.

### From inside an agent (MCP)

Agents don't run inside mito; they call it. Add the mito MCP server to every coding agent on this computer:

```sh
mito mcp install                  # Claude Code, Codex, Gemini CLI and OpenCode, whichever are installed
mito mcp install --agent codex    # just one
mito mcp install --dry-run        # say what would change
```

Claude Code gets it through `claude mcp add` (user scope); Codex in `~/.codex/config.toml`; Gemini CLI in `~/.gemini/settings.json`; OpenCode in its config. Every other setting stays as it was, and running it again changes nothing that is already right. Restart the agents afterwards. The computer also needs to be logged in to the network (`mito pair` or `mito login`). By hand, for any MCP client, the server is `mito mcp` on stdio.

The tools: `mito_devices` (free memory, battery and installed agents per device), `mito_run`, `mito_spawn_agent`, `mito_continue`, `mito_job`, `mito_jobs`, `mito_diff` (what a job changed), `mito_cancel`, `mito_pause`, `mito_resume`, `mito_restart`, and the run tools below, plus the scheduling tools. An agent can then fan work out across your machines and collect the results.

### Runs: agents that talk to each other, on any device

Every `mito mcp` session is the orchestrator of a **run**: the jobs it starts belong to it. An agent job it starts runs as a **cell** of that run. The worker gives the job a token of its own (gone when the job ends), wires the mito tools into the agent, and adds a brief: where it runs and for whom, that its final message is its result, that its changes go home as a patch, and how to reach the others. A cell can start cells of its own; they join the same run as its children.

The agents of a run reach each other through the coordinator, wherever each one runs:

| Tool | CLI | What it does |
|---|---|---|
| `mito_peers` | `mito peers` | The orchestrator and every job, with agent, device, state and task |
| `mito_send` | `mito send <to> <text>` | A message to a job id, `parent`, `orchestrator`, or `run` (everyone) |
| `mito_inbox` | `mito inbox [--wait N]` | Unread messages; can wait up to 120 s for one |
| `mito_runs` | `mito runs` | Every run, whether its orchestrator is still there, job counts, unread mail |
| `mito_adopt` | | Take over a run whose orchestrator stopped |

The orchestrator beats every 10 seconds while its session is open, so everyone can see whether it is still there (it counts as stopped 30 s after its last beat). If the session on your laptop stops, open any agent with mito, ask it to look at `mito_runs`, and `mito_adopt` the run: it gets every job's state, result and changes so far, the messages waiting for the orchestrator, and the jobs it starts from then on join that run. A cell's token reaches only its own run. People can read along with `mito inbox --all` and answer with `mito send`.

Restart a finished job from the start with `mito restart <id> [--device other]`, or have the coordinator do it on failure: `mito run --restart-on-fail 2 …` (at most 5) runs it again, preferring another device, when it fails, times out or runs out of memory.

### Scheduled jobs

The coordinator can start a job for you later, once or on a repeat. Schedules are stored in its database, so they survive restarts, and a restart never replays a backlog of missed runs.

```sh
mito schedule add --cron "0 2 * * *" --device desktop -- cargo test     # nightly
mito schedule agent --every 6h --device laptop --repo https://github.com/me/app claude "triage new issues"
mito schedule add --in 20m -- ./check-deploy.sh                          # once, soon
mito schedule add --at 2026-12-17T09:00 --tz Asia/Kolkata -- ./report.sh
mito schedule list
mito schedule pause|resume|run-now|rm <id>
mito schedule runs <id>                                                  # started / skipped / missed
```

Useful flags: `--if-unavailable skip|wait|catch-up` (default `wait` up to `--wait-limit`, 1 hour for repeats), `--if-running skip|queue|allow` (default `skip`), `--only-when-charging`, `--min-battery 50`, `--jitter 300`. Cron uses the coordinator's time zone unless you pass `--tz`; a time that does not exist when clocks spring forward runs at the next valid minute, and one that happens twice runs once. Scheduled agent jobs get a 30 minute time limit unless you set `--timeout`.

Agents can schedule too, through MCP: `mito_schedule`, `mito_schedules`, `mito_unschedule`, `mito_schedule_pause`, `mito_schedule_resume`. The coordinator limits them: 20 active schedules per token, repeats no faster than every 5 minutes, repeats expire after 30 days (resume renews), and a scheduled agent can nest schedules 3 deep. Clients manage their own schedules and see everyone's; admins manage all. API: `/api/schedules` (see `docs/scheduling.md`).

## How placement works

A job asks for `resources.mem_mb` (default 256; 768 for Claude Code). For each eligible device, the scheduler computes the room it has as the smaller of:

- **committed**: total RAM, minus what the device keeps for itself (`reserve_mb`: 1/8 of RAM on desktops, 1/3 on phones), minus every reservation already placed there;
- **live**: what the OS reports as available right now, minus the reserve, minus jobs placed in the last 15 s whose memory has not shown up yet.

The job goes to the device with the **most headroom left after placing it** (worst fit). This spreads load instead of packing one machine. Near-ties go to the less busy CPU, then to the device running fewer jobs. A device is skipped if it is offline, draining, at its job limit, out of CPU, missing the needed agent, platform, tag or backend, or not accepting work (for example a phone below its battery threshold). A job that can't be placed stays queued with a plain-language reason (`waiting for 2000 MB of free memory (most room: 1848 MB on sim-laptop)`, `needs 9000 MB but the largest device has 7168 MB usable`, `phone is not accepting work (battery 14% below 20%)`).

## Failure handling

| Event | What happens |
|---|---|
| Worker loses its connection | Its jobs keep running. Output and results queue in an outbox (capped; results are never dropped). The worker reconnects with backoff and re-attaches its jobs. |
| Device gone longer than the grace period (default 30 s) | Its jobs are re-queued elsewhere (attempt 2, 3… up to `max_retries`). When it returns it is told to kill its stale copies. |
| Worker process killed | Its job processes die with it (Job Object on Windows, `PDEATHSIG` on Linux/Android), so nothing runs unowned. |
| Coordinator restarts | Jobs and history are in SQLite; running jobs wait for their workers to reconnect and are re-attached. |
| Worker silent but connected (phone asleep) | Treated as disconnected after 15 s without telemetry. |
| Job over its memory limit / timeout | The whole process tree is killed. State `memory_exceeded` / `timed_out`, with peak memory recorded. |
| Job fails and has `restart_on_fail` left | It is queued again, preferring a device it hasn't failed on; `restarts` counts the tries. |
| The agent orchestrating a run stops | Its jobs keep running and their messages wait. Another session sees the run as stopped in `mito_runs` and can `mito_adopt` it. |
| The main machine (coordinator) goes away | Its standby takes over after 20 s from a copy at most a few seconds old, and workers and clients move to it. See below. |

### The standby: surviving the main machine going away

The coordinator runs on one machine, usually the laptop. Choose a second device that runs the desktop app as its **standby**:

```sh
mito standby desktop     # choose it
mito standby             # show it, and where it would take over
mito standby --off       # no standby
```

Or in the desktop app: open the device and choose **Make standby**.

The standby pulls a copy of the coordinator's database every 5 seconds (finished jobs' logs left out), using a token that can do nothing but that. Workers, the CLI, `mito mcp` sessions and the desktop apps learn its address. If the main machine stops answering for 20 seconds (closed lid, crash, lost network), the standby serves its latest copy as the coordinator. Workers reconnect to it with their running jobs, and everything else carries on there: jobs, runs, messages, schedules.

When the main machine is back, it checks whether its standby took over. If the standby has anything worth taking back (more devices online, more jobs, or more finished ones), the main machine takes the standby's copy, keeps its own logs for jobs the copy has none for, restarts from it, and tells the standby to step down. Workers come home as their connections drop. `mito status` shows the standby, or that the machine you're talking to is serving as one.

Limits: there is one standby. If the two machines can't reach each other but both stay up (a network split), both serve until they can talk again, and then the main machine keeps whichever copy has more; work recorded only on the other is lost. The last few seconds before the main machine went away may not be in the copy: a job submitted then is lost (the standby has never heard of it, and stops it), and one that started then runs again from the beginning.

## Adding devices

**Same Wi-Fi.** The coordinator broadcasts a UDP beacon on port 47070, so `mito-worker --pair <code>` finds it with no address.

**Different networks.** Install [Tailscale](https://tailscale.com) on each device and use the coordinator's Tailscale address: `mito-worker --coordinator 100.101.102.103:7070 --pair <code>`. WireGuard then encrypts all traffic between devices.

**Android phone, app.** Install [`mito-android.apk`](https://github.com/FirePheonix/agent-distib-compute/releases/latest/download/mito-android.apk). In the desktop app choose **Add a device → Mitochondria app (laptop or phone)**, enter the address and code in the phone app, then open **This phone** and turn on **Share this phone**. The worker runs inside the app as a foreground service ("Sharing this phone" notification) and stops taking new jobs below the battery level you pick.

**Linux box (phone app).** Under **This phone**, **Install the Linux box** downloads Ubuntu 24.04 (about 30 MB, checked against a pinned hash) and unpacks it inside the app, so jobs can use `apt`, `npm`, `python` and `git` on the phone with no Termux. Submit one with `mito run --linux-box "npm test"` (or `linux_box: true` through MCP); only phones with a box are considered. It runs through proot, so expect it to be slower than native. Remove it from the same card. See [docs/linux-box.md](docs/linux-box.md).

**Android phone, Termux.** Install Termux (and optionally Termux:API and Termux:Boot) from F-Droid. In the desktop app, open **Add a device**, choose **Android phone**, and paste the command it shows into Termux. It looks like this:

```sh
pkg install -y curl && curl -fsSL https://github.com/FirePheonix/agent-distib-compute/releases/latest/download/mito-android-arm64.tar.gz | tar xz \
  && cd mito-android-arm64 && bash packaging/termux/install.sh --binary ./mito-worker --coordinator 192.168.1.20:7070 --pair 123456
```

Leave out `--binary ./mito-worker` to build the worker on the phone from a checkout of this repo instead.

The installer pairs the worker. It also starts the worker under `termux-wake-lock` and registers it with Termux:Boot. Termux holds a foreground-service notification while it runs, and the worker updates it ("Running 2 jobs"). The worker stops taking new work below `--min-battery` unless charging (the worker default is 20%; the Termux installer sets 30%); `--only-charging` is stricter. Phones reserve a third of their RAM for Android itself. Also set Termux's battery usage to *Unrestricted*, or Android may still kill it.

**Background service.** Use `packaging/systemd/mito-worker.service` on Linux, `packaging/launchd/dev.mito.worker.plist` on macOS, and `packaging/windows/install-worker.ps1` on Windows.

## Phone app

```sh
cd mobile && npm install && npx expo start
```

The app pairs with a 6-digit code and stores the token in the OS keystore. It shows devices with live memory, CPU and battery, and lists jobs by state. You can follow a job's output live, cancel or re-run it, drain a device, and start a command or agent on a chosen device. The coordinator's web dashboard also works in a phone browser.

## Monitoring

The coordinator keeps an hour of 10-second (and a day of 1-minute) history per device, computes job statistics, serves Prometheus metrics and can send alerts to ntfy, Discord, Slack or any webhook.

```sh
mito stats --window 24h          # success rate, p50/p95, failures
mito history laptop              # CPU / memory sparklines
mito alerts add-webhook https://ntfy.sh/my-topic --kind ntfy
curl -H "Authorization: Bearer $TOKEN" http://coordinator:7070/api/metrics
```

See [docs/monitoring.md](docs/monitoring.md).

## Security model

- Everything except `/api/health`, `/api/pair` and the dashboard's static files requires a bearer token. That means the admin token, or a token minted by trading a one-time, 10-minute pairing code.
- The worker protocol is plain WebSocket. On a trusted home LAN that's acceptable. Anywhere else, run it over Tailscale/WireGuard rather than exposing port 7070.
- Jobs run **as the user who started the worker**, with that user's agent logins. Pairing a device to your coordinator means trusting anyone holding a token for it with that account. Only pair devices you own.
- Workspaces isolate files, not privileges. For untrusted code use the Docker backend (`"backend": "docker", "image": …`), which mounts only the workspace and applies `--memory`/`--cpus`.
- Jobs in existing directories (`workspace: {type: path}`) are refused unless the worker runs with `--allow-path-workspaces`.
- An agent job's own token is a client token for that job alone. It reaches only its own run, is written to a private file in the job's directory (never on a command line or in a log), and is revoked when the job ends.
- The standby's token is an admin token that can only fetch the database copy. It is replaced every time the standby reconnects. The copy holds other tokens only as hashes, but it does hold the admin token, as the main machine's database does; that is what lets the same logins work on the standby. Choose a standby you trust as much as the main machine.

## Development

```sh
cargo test --workspace          # about 290 tests: unit, real multi-worker clusters, chaos, failover, and the HTTP API
cargo test -p mito-worker --test cluster -- --ignored   # also runs the real Claude Code CLI as a job
cd mobile && npx tsc --noEmit
```

See [docs/validation.md](docs/validation.md) for what has been verified and the runbook for real-hardware testing.

## License

Apache License 2.0. See [LICENSE](LICENSE).
