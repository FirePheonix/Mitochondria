# Docker test network: report

Date: 2026-12-22. Setup: `scripts/docker-net/` (see its README). Windows 11 laptop (12 cores, 16 GB) runs the coordinator on port 7171 and a worker; Docker Desktop (2 GB VM) runs two Linux workers, `mito-dev-a` (`--memory 1g`) and `mito-dev-b` (`--memory 640m`). `claude` in the containers is a stand-in (`fake-claude`): same stream-json events, real memory, a real file edit, no login. The laptop worker runs with the real `claude`/`codex`/`opencode` hidden from its PATH, so no test could start them.

## Results

| # | Scenario | Result |
|---|---|---|
| 1 | Containers report their real memory | **FAIL, fixed** (`99b04a9`). They reported the VM (1.9 GB) instead of 1 GB / 640 MB. Now 1.0 GB / 640 MB. |
| 2 | Placement spreads work | PASS after fix 1. 6 × 256 MB Linux jobs → 3 on dev-a, 2 on dev-b, the 6th queued: "waiting for 256 MB of free memory (most room: 122 MB on mito-dev-a)". Before the fix dev-b took 3 (768 MB in a 640 MB box). |
| 3 | RAM moves; a job over its own limit is stopped | PASS. A 450 MB hold took dev-a from 1.5 G to 1.1 G free. A job with `--max-mem 128` holding 300 MB ended `memory_exceeded`. Its reported peak was **2138 MB**: **FAIL, fixed** (`2d27763`), now 306 MB for a 300 MB hold. |
| 4 | Agent sharing (`mito agent claude … --repo`) | PASS. Placed only on devices with `claude`, cloned the repo in the container, streamed 6 events, `mito diff` returned the patch (`NOTES.md`, +1). |
| 5 | Terminal: laptop → coordinator → worker → PTY in the container | PASS. `--pty` job saw `stdin_tty=true stdout_tty=true`; text sent through `POST /api/jobs/{id}/input` came back `got:hello from the laptop`. (`mito run --pty` only forwards a real terminal's keys, by design.) |
| 6 | Device lost mid-job (`docker kill`) | PASS. Job `orphaned` at once, re-queued after the 20 s grace, ran on dev-a as attempt 2. |
| 7 | Job pushes the container past its Docker limit | **PARTIAL, fixed** (`76a31fb`, `9902daf`). Kernel killed the job at ~629 MB; the worker and device survived, but the job read `failed, exit 137`. Re-run on the fixed image: `memory_exceeded`, log line "this device ran out of memory and the kernel stopped the job". |
| 8 | Desktop app (Electron + mitod, real data) | PASS. Devices page shows the containers with real totals and live memory under load. |
| 9 | Agents see what each device can build with (`mito mcp` → `mito_devices`) | PASS. The laptop lists `kind: computer` and 11 toolchains with bare versions (node 22.12.0, python 3.11.15, rust 1.97.1, …); the containers list git 2.39.5. No paths, usernames or other software. |
| 10 | A job that needs a toolchain (`needs: ["node"]`, `--needs node`) | PASS. Ran on the laptop (`v22.12.0`). An agent job needing python stayed queued with a reason per device: "mito-dev-b: needs python; mito-dev-a: needs python; laptop: claude is not installed". |
| 11 | Phones don't take coding agents or repo builds unless named | PASS (scheduler tests `phone_skips_agent_jobs`, `phone_skips_repo_jobs`, `phone_runs_agents_when_named`, `phone_still_takes_plain_commands`). No phone in this network. |

## Bugs fixed (each with a test that failed first)

1. **Threads counted as processes on Linux** (`crates/mito-worker/src/telemetry.rs`). sysinfo lists every `/proc/<pid>/task` entry as a process carrying the whole RSS, so a job's tree sum was multiplied by its thread count. A Node agent (~10 threads) would trip `--max-mem` and the share limit at a tenth of the memory it claims. Test: `threads_do_not_multiply_a_process_memory` (562 MB counted for 69 MB → passes).
2. **Cgroup-blind memory in containers** (`crates/mito-worker/src/cgroup.rs`, new). The worker now reports the tightest cgroup v2 limit up its path (or v1), with that cgroup's usage, and keeps a small reserve (1/8, 64 MB–4 GB) inside a container instead of the desktop's 512 MB floor. Tests: `max_means_no_limit`, `finds_the_v2_line`, `a_tighter_cgroup_wins`, `small_reserve_inside_a_container`.

3. **Page cache counted as used in containers** (`cgroup.rs`). `memory.current` includes inactive file cache, which the kernel drops before it kills anything; after a clone a container looked fuller than it was. Now the working set, as `docker stats` shows. Test: `page_cache_the_kernel_can_drop_is_not_used`.
4. **Container OOM read as a plain failure** (scenario 7). The worker notes the cgroup's `oom_kill` count when a job starts; a job killed (137 or by signal) while it rises ends `memory_exceeded`. The coordinator's summary for a memory stop without a limit now says "its device ran short of memory" instead of always blaming the share. Tests: `a_kill_while_the_device_ran_out_is_an_oom`, `a_job_stopped_for_memory_without_a_limit_blames_the_device`.

## What agents can see about a device

Through `mito mcp` an agent gets, per device: name, `kind` (phone or computer), platform, OS version, cores, memory and its share, installed agents by kind, and toolchains from a fixed list of 15 (node, bun, deno, python, rust, go, java, dotnet, ruby, php, gcc, clang, cmake, docker, git) as name and bare version. Detection runs each binary's `--version` with a 3 s timeout; anything that isn't digits and dots is dropped. `mito-worker --no-toolchains` (or `MITO_NO_TOOLCHAINS=1`) turns it off.

Not exposed to agents, but worth knowing: the worker sends the coordinator each agent's **full path** (`C:\Users\<name>\…\claude.exe`) and the machine's **hostname**, and the REST API returns them to any client token. The desktop and mobile Terminals pages use that path to start an agent in a shell that may not have it on PATH, so closing this means the worker resolving `claude` itself when a terminal names it, then sending only the kind.

## Found, not fixed

- **A worker given an expired `--pair` code fails even when it has a saved token** for that coordinator. A restarted container (or a service unit that keeps `--pair` in its command) exits with `pairing refused (403)`. The test scripts now pair once with `--pair-only`; the worker could fall back to the saved token.
- **`mito-daemon` `tests/control.rs`**: two tests share a temp directory and race when run in parallel (pre-existing). They pass with `--test-threads=1`.
- **Pre-existing test failure on Linux**: `tests/cluster.rs::runs_coding_agents_with_their_cli_conventions` fails on the base commit too (assertion at line 558).
- App header says "Joined · DESKTOP-O90DPE1" (the hostname) after joining with the name `desktop-app`. A rejoin leaves the old device row offline in the list.

## Re-run

```powershell
docker build -f scripts/docker-net/Dockerfile -t mito-net-worker .
scripts/docker-net/up.ps1
$env:MITO_URL='http://127.0.0.1:7171'; $env:MITO_TOKEN='mito-net-local-token'
mito run --platform linux --mem 256 "sleep 20"          # placement
mito agent claude "note this mem=150 secs=6" --repo https://github.com/octocat/Hello-World.git
scripts/docker-net/down.ps1 -Wipe
```
