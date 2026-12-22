# Desktop theme refresh and Docker test network: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A repeatable Docker test network that exercises sharing, agents, terminals and memory end to end, plus a Watermelon-grade theme for the desktop UI.

**Architecture:** Part A adds `scripts/docker-net/` (Dockerfile, stand-in agent, up/down scripts) and a report. Part B changes `desktop/ui` only: tokens in `styles.css`, a stage wrapper in `components/layout.tsx`, a new `components/Cristae.tsx` backdrop, a `PixelMeter` replacing the bar inside `MemoryBar.tsx`.

**Tech Stack:** Rust workers built in `rust:1-bookworm`, Docker Desktop, PowerShell/bash; React 19 + Tailwind 4 + Vite in `desktop/ui`.

**Spec:** `docs/superpowers/specs/2026-12-22-desktop-theme-and-docker-test-design.md`

## Global Constraints

- No user credentials in any container. The `claude` inside containers is a stand-in script.
- Commits are small and frequent; no Co-Authored-By trailer (user rule).
- Dark and light must both be checked by screenshot for every UI task.
- `npm run typecheck` in `desktop/ui` passes after every UI task.
- Respect `prefers-reduced-motion` in anything animated.

## Review Focus

- A container reports the VM's 2 GB instead of its `--memory` limit: the scheduler over-places. Scenario 1 records which; Task A3 checks it.
- Offline device / zero devices: the backdrop's pressure value must be 0, not NaN. Task B2 test.
- Long device and job names inside the stage card truncate instead of widening the card. Task B1 screenshot with mock long names.
- Light mode dither must stay faint (ink on paper), not a grey wash. Task B2 screenshot.
- Worker killed mid-job: job must re-queue, not stay "running". Task A3 scenario 6.

---

## Part A: Docker test network

### Task A1: Linux worker image with a stand-in Claude

**Files:**
- Create: `scripts/docker-net/Dockerfile` (stage 1 `rust:1-bookworm` builds `mito-worker` and `mito`; stage 2 `debian:bookworm-slim` with git, ca-certificates, procps, the binaries and `fake-claude`)
- Create: `scripts/docker-net/fake-claude` (bash; installed as `/usr/local/bin/claude`)
- Create: `scripts/docker-net/README.md`

`fake-claude` behaviour: accept and ignore `-p`, `--output-format`, `--verbose`, `--`; the last argument is the prompt. Print Claude stream-json lines (`system/init`, three `assistant` text events ~1 s apart, `result/success`). If the prompt contains `mem=<N>`, hold N MB of real memory (via `mito-worker stress` or `head -c ... | tail`) for the duration. Append a line to `NOTES.md` in the cwd so the patch is non-empty.

- [ ] Build: `docker build -t mito-net-worker scripts/docker-net` succeeds.
- [ ] Check: `docker run --rm mito-net-worker claude -p --output-format stream-json --verbose -- "hello mem=50"` prints 5 JSON lines and exits 0.
- [ ] Commit.

### Task A2: Bring the network up and down

**Files:**
- Create: `scripts/docker-net/up.ps1`: starts `mito-coordinator` (native, own `--data-dir` under `%TEMP%\mito-net`, fixed `--token`), a native laptop worker, gets a pair code with `mito pair-code`, runs `mito-dev-a` (`--memory 1g`) and `mito-dev-b` (`--memory 640m`) with `--coordinator host.docker.internal:7070 --pair <code> --name <container>`.
- Create: `scripts/docker-net/down.ps1`: removes the two containers and stops only the processes `up.ps1` started (pids saved to the data dir).

- [ ] Run `up.ps1`; `mito status` lists 3 online devices; `claude` appears in AGENTS for the two containers.
- [ ] Run `down.ps1`; containers gone, the pids are no longer running.
- [ ] Commit.

### Task A3: Run the scenarios and write the report

**Files:**
- Create: `docs/testing/2026-12-22-docker-network-report.md`

For each of the spec's 8 scenarios: the exact commands, the output that matters, PASS/FAIL, and the cause for any FAIL. Scenario 4 uses a local bare repo served to containers (a `git daemon` on the host, or a repo bind-mounted read-only and cloned by path) so `--repo` works offline.

- [ ] Scenarios 1-7 run from the CLI; outputs pasted.
- [ ] Scenario 8: Electron app started against the real daemon with `--remote-debugging-port`, screenshot of Devices showing the containers.
- [ ] Commit the report. Bugs found are listed with file:line; only small, clearly-ours fixes are made, each in its own commit with a test.

## Part B: Desktop theme

### Task B1: Tokens, mono font and the stage card

**Files:**
- Modify: `desktop/ui/src/styles.css` (palette to warm graphite / warm paper; add `--mono`, `--ember`; `.stage` rules)
- Modify: `desktop/ui/src/components/layout.tsx` (wrap the routed page in `<main className="stage">` with the backdrop slot behind it)
- Modify: `desktop/ui/package.json` (add `@fontsource-variable/geist-mono`)

- [ ] Typecheck passes.
- [ ] Screenshots `?mock` Home, Devices, a Session, in dark and light: content sits on a rounded card 8px off the edges; long names truncate.
- [ ] Commit.

### Task B2: Cristae backdrop

**Files:**
- Create: `desktop/ui/src/components/Cristae.tsx`: `export function Cristae({ pressure, strength }: { pressure: number; strength: "full" | "faint" }): JSX.Element`
- Create: `desktop/ui/src/lib/pressure.ts`: `export function networkPressure(devices: Device[]): number` returning used/total of online devices in [0,1], 0 when none.
- Replace the current `DotField` use on Home and behind the stage.

Algorithm (not determined by the signature): canvas at 1/3 resolution, `image-rendering: pixelated`; for each column compute 5 membrane ribbons `y_k(u,t) = base_k + amp_k * sin(freq_k*u + phase_k + t*speed_k) + 0.04*fbm(u*3+k, t*0.05)`; a pixel's intensity is `exp(-d²/w²)` of its distance d to the nearest ribbon, plus fbm clouds scaled by `0.6 + 0.8*pressure`; threshold against the 8x8 Bayer matrix; twinkle 0.2% of pixels. Ink is `--ink` alpha 40 (soft) / 92 (strong) in dark, 34 / 78 in light. Redraw at most every 90 ms; static under reduced motion.

- [ ] `networkPressure([])` is 0; offline devices are ignored (checked by a small `node --experimental-strip-types` assertion script, `desktop/ui/src/lib/pressure.check.ts`).
- [ ] Screenshots dark and light; full on Home, faint elsewhere.
- [ ] Commit.

### Task B3: Pixel meters and the live side panel

**Files:**
- Modify: `desktop/ui/src/components/MemoryBar.tsx`: render cells (used = ink, reserved = ember, free = line) via `export function PixelMeter({ used, reserved, total, cells = 24 })`.
- Modify: `desktop/ui/src/pages/Sessions.tsx` and `Jobs.tsx`: right panel with the device's `PixelMeter` and the existing terminal/transcript.

- [ ] Typecheck; screenshots dark and light of sidebar devices, Devices page, a session with the panel.
- [ ] Commit.

### Task B4: Mobile tokens (after desktop is accepted)

- Modify: `mobile/src/theme.ts` to the same palette and mono; no layout changes in this pass.
- [ ] `npx tsc --noEmit` in `mobile` passes. Commit.

## Part C: computers do the heavy work; agents can read device specs (added 2026-12-22 from the user)

User: Claude should run on laptops and desktops, not on Android, and phones shouldn't compile code. Agents should be able to read, through MCP, what a device is and what is installed on it (Node.js, Python...), without hurting privacy.

### Task C1: Phones don't get agents or builds unless asked

**Files:** Modify `crates/mito-coordinator/src/scheduler.rs` (`eligible`), tests in the same file.

Rule: on an Android device, a job is not eligible when it is an agent job or has a git workspace (`--repo`), unless the job names that device, asks for `platform: android`, or uses the Linux box backend. Reason: `"coding agents and repository builds stay on computers; name the phone or use --platform android to send it there"`. Plain commands still go to phones.

- [ ] Tests `phone_skips_agent_jobs`, `phone_skips_repo_jobs`, `phone_runs_agents_when_named`, `phone_still_takes_plain_commands` fail, then pass. Coordinator suite green. Commit.

### Task C2: Toolchain inventory, version numbers only

**Files:** Create `crates/mito-worker/src/toolchains.rs`; modify `crates/mito-proto/src/lib.rs` (`Toolchain { name, version }`, `DeviceInfo.toolchains`, serde default + skip when empty); `crates/mito-worker/src/lib.rs` (detect once at start, `--no-toolchains` / `MITO_NO_TOOLCHAINS` turns it off); `crates/mito-worker/src/main.rs` (flag).

- `pub fn parse_version(output: &str) -> Option<String>`: the first `\d+\.\d+(\.\d+)?` run, digits and dots only, nothing else from the output.
- `pub fn detect() -> Vec<Toolchain>`: a fixed allow-list (node, bun, deno, python, rust, go, java, dotnet, ruby, php, gcc, clang, cmake, docker, git), each found with `platform::which`, run with its version flag, 3 s timeout, in parallel.
- Privacy: only allow-listed names and a version number leave the device. No paths, no usernames, no env, no package lists. Off switch per device.

- [ ] Tests `parses_common_version_strings` (node `v22.12.0`, `Python 3.12.4`, `go version go1.23.2 windows/amd64`, `openjdk version "21.0.2"`, `rustc 1.83.0 (90b35a623 2024-11-26)`, `git version 2.47.1.windows.1`, `Docker version 27.3.1, build ce12230`) and `never_returns_paths_or_names` (an output containing `/Users/alice/.nvm/versions/node/v20.1.0/bin/node` gives `20.1.0`) fail, then pass. Proto round-trip of an old `DeviceInfo` without `toolchains` still parses. Commit.

### Task C3: Agents see it through MCP and can require it

**Files:** `crates/mito-cli/src/mcp.rs` (`mito_devices` adds `"toolchains": {"node": "22.12.0", ...}` and `"kind": "computer" | "phone"`; `needs` on `mito_run`/`mito_spawn_agent`; the instructions mention both); `crates/mito-proto/src/lib.rs` (`Placement.needs: Vec<String>`); `scheduler.rs` (`eligible`: `"needs node"`); CLI `--needs`.

- [ ] Tests `needs_a_toolchain` (scheduler) fails, then passes. Live check on the Docker network: `mito_devices` through `mito mcp` shows git on the containers and node/python on the laptop; `mito run --needs node` lands on the laptop. Commit.
