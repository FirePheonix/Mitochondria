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
| 7 | Job pushes the container past its Docker limit | PARTIAL. Kernel killed the job at ~629 MB; the worker and device survived. But the job reads `failed, exit 137` instead of `memory_exceeded` with a reason. |
| 8 | Desktop app (Electron + mitod, real data) | PASS. Devices page shows the containers with real totals and live memory under load. |

## Bugs fixed (each with a test that failed first)

1. **Threads counted as processes on Linux** (`crates/mito-worker/src/telemetry.rs`). sysinfo lists every `/proc/<pid>/task` entry as a process carrying the whole RSS, so a job's tree sum was multiplied by its thread count. A Node agent (~10 threads) would trip `--max-mem` and the share limit at a tenth of the memory it claims. Test: `threads_do_not_multiply_a_process_memory` (562 MB counted for 69 MB → passes).
2. **Cgroup-blind memory in containers** (`crates/mito-worker/src/cgroup.rs`, new). The worker now reports the tightest cgroup v2 limit up its path (or v1), with that cgroup's usage, and keeps a small reserve (1/8, 64 MB–4 GB) inside a container instead of the desktop's 512 MB floor. Tests: `max_means_no_limit`, `finds_the_v2_line`, `a_tighter_cgroup_wins`, `small_reserve_inside_a_container`.

## Found, not fixed

- **Container OOM reads as a plain failure** (scenario 7). Exit 137 with the cgroup's `memory.events` `oom_kill` rising should end `memory_exceeded` with "the device ran out of memory". The worker already does this for its own systemd scope; the container case needs the same check against `cgroup::current()`'s directory.
- **A worker given an expired `--pair` code fails even when it has a saved token** for that coordinator. A restarted container (or a service unit that keeps `--pair` in its command) exits with `pairing refused (403)`. The test scripts now pair once with `--pair-only`; the worker could fall back to the saved token.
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
