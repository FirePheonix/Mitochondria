# Loom, Memory and Storage Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let anyone looking at Weft see every agent working across every device, as it works; let the owner choose how much memory each device gives Weft and see where that memory goes; and let them clear Weft's cache on any device, the phone included.

**Architecture:** Agents emit structured events (`claude -p --output-format stream-json --verbose`). Those events travel through the log stream Weft already has. The coordinator distils each job's *current activity* from them. One shared JavaScript renderer turns them into a Claude-Code-style transcript, used by the desktop app on Windows, macOS and Linux, and by the web dashboard. The phone app uses the same parser with a React Native view. The protocol gains optional fields only, so old workers keep working. Memory and storage follow the same pattern: the worker measures and acts, the coordinator relays, and three screens show it.

**Tech Stack:** Rust (weft-proto, weft-worker, weft-coordinator, weft-cli), plain JS and CSS (desktop/ui, dashboard), Expo / React Native / TypeScript (mobile), `node --test` for the shared JS.

**Spec:** this document's "What we are building" section, from the owner's request on 2026-12-17:
- See which agents run where, live, in a terminal-like view, on the desktop (macOS included), phone and web.
- A "remove cache" option, usable from the phone.
- Set how much RAM each device gives Weft, from the apps, and monitor what uses how much.

---

## What we are building

### 1. Loom: watch every agent, everywhere

Weft is named after weaving. The Loom view leans on that so it feels like Weft's own thing, not a copy of another remote-terminal app such as [Lunel](https://github.com/lunel-dev/lunel). Lunel is a remote IDE for *one* machine: files, an editor, a terminal. Loom is a control room for *many* agents on *many* devices.

- **Threads:** each running agent is a thread. Threads hang from their orchestrator, so a session reads as a tree.
- **Lanes:** the side rail groups threads by device: 💻 laptop, 📱 phone with its battery, 🖥 desktop.
- **Transcript:** selecting a thread opens its transcript in a terminal-styled pane.
  - Actions show as `●` lines, results as `⎿`, file edits as coloured diffs.
  - The agent's to-do list stays pinned at the side.
  - The final answer comes with its cost, turns and duration.
- **Switcher:** a strip at the bottom with keys `Ctrl+1…9` and `Ctrl+Tab`. **⊞ Split** shows 2 or 4 transcripts at once.
- **Phone:** a **Live** tab with the same tree. Each thread opens a full-screen transcript, and you swipe between threads.

```
┌ Loom ──────────────────────────────────────────────────────────────────┐
│ LANES          │ ◆ Orchestrator · Claude · 💻 DESKTOP-O90DPE1   12m 48k │
│ 💻 DESKTOP  1  │ ├─ proto README  📱 CPH2737 · box  ● Write(README.md)   │
│ 📱 CPH2737  3  │ ├─ cli README    📱 CPH2737 · box  ◌ queued: memory     │
│    ▮▮▮▯ 64%    │ └─ worker README 📱 CPH2737 · box  ✓ done · $0.04       │
│                ├────────────────────────────────────────────────────────┤
│                │ ● Read(crates/weft-proto/src/lib.rs)                   │
│                │   ⎿ 412 lines                                          │
│                │ ● Write(README.md)                                     │
│                │   ⎿ + # weft-proto                                     │
│                │ ☑ list message types   ☐ explain the job lifecycle     │
│                ├────────────────────────────────────────────────────────┤
│                │ [1 orchestrator] [2 proto 📱] [3 cli 📱] [4 worker 📱] ⊞ │
└────────────────┴────────────────────────────────────────────────────────┘
```

### 2. Memory: give, and see where it goes

- **Give:** a **Memory for Weft** slider on every device.
  - The desktop app already has one. The phone gets one too, with presets 512 MB, 1 GB, 2 GB, 3 GB and No limit.
  - The owner can also change *another* device's limit from the desktop app or the dashboard, unless that device turned off "Let my other devices change this".
- **See:** a stacked bar per device, refreshed every few seconds:

```
CPH2737 · 7.3 GB
[ Android & other apps ████████ ][ Weft 38M ▌][ proto README 312M ██ ][ free for Weft ░░ ][ kept for phone ▒▒▒ ]
proto README  312 MB now · peak 401 MB · limit 600 MB
```

### 3. Storage: clear Weft's cache

A **Storage** card on each device shows what Weft keeps there. Each row shows its size and a **Clear** button, and there is a **Clear all caches** button. The confirmation says exactly how much will be freed.

| Row | What it is | Safe because |
|---|---|---|
| Finished job folders | `workspaces/<job>` of jobs that ended | Running jobs are never touched |
| Change snapshots | Left-over `snapshots/<job>` | Only exists while a job runs |
| Linux box package cache | apt `.deb` files and lists, npm `_cacache`, pip cache | apt, npm and pip re-download on demand |
| Linux box temp | the box's `/tmp` | Skipped while a box job runs |

What you *installed* (for example Claude Code, 325 MB) is not cache. It's listed separately and removed only with **Remove the Linux box**.

---

## Global Constraints

- **Protocol:** every new field in `weft-proto` is `#[serde(default)]`, plus `skip_serializing_if` for options. A v0.1.2 worker must still connect to the new coordinator, and the reverse.
- **No new frameworks:** desktop/ui and dashboard stay plain JS. No inline scripts and no `eval`, so the strict CSP (`script-src 'self'`) still holds.
- **One desktop codebase:** the desktop UI is the same on Windows, macOS and Linux. No OS-specific UI code.
- **Admin only:** changing another device's memory limit, and cleaning another device, need an admin token. Client and worker tokens get 403.
- **Running jobs are untouchable:** cleaning never removes a running job's workspace or the `snapshots/<job>` of a running job.
- **Never follow symlinks:** cleaning inside the box measures and deletes with `symlink_metadata` and reuses `linuxbox::crosses_symlink`.
- **Phone polling:** the phone polls only while its screen is focused (existing rule in `phone.tsx`).
- **Copy:** UI text is plain language ("Memory for Weft", "Clear", "kept for phone"). No jargon such as RSS, cgroup or PTY.
- **Commits:** granular, with no `Co-Authored-By` trailer (owner's rule).

## Review Focus

1. **Agent output that isn't JSON:** stderr noise, a user who passed `--output-format text`, or an older agent. The transcript shows those lines as plain terminal text, and nothing breaks. *(Test in Task A5: `plain_lines_become_text_events`.)*
2. **A huge tool result**, for example a 5 MB file read. The transcript shows its first 40 lines with "+N more", and the page stays responsive. *(Test in Task A5: `long_tool_results_are_folded`.)*
3. **A memory limit set below what running jobs already use.** Running jobs continue, nothing new is placed, and the bar explains "over the limit; new work waits". *(Test in Task B2: `lowering_the_limit_never_kills_running_jobs`.)*
4. **Clear pressed while a box job runs.** The box rows are skipped and reported as "in use", and the folders are cleared. *(Test in Task C1: `box_caches_are_skipped_while_a_box_job_runs`.)*
5. **Opening a thread mid-run, or after a reconnect.** The transcript is rebuilt from the stored log from seq 0, and a `tool_result` still pairs with its `tool_use` across page boundaries. *(Test in Task A5: `results_pair_with_calls_across_chunks`.)*

---

## File Structure

| File | Responsibility |
|---|---|
| `crates/weft-proto/src/lib.rs` | New optional fields: `JobSpec.group`, `JobSpec.parent`, `Job.activity`, `Job.mem_now_mb`, `Telemetry.jobs_mem`, `Resources.weft_mem_mb`, `DeviceInfo.remote_share`, plus messages `SetShare`, `Clean`, `CleanReport` |
| `crates/weft-proto/src/agents.rs` | `AgentDef.live_args` and the `build_args` rule |
| `crates/weft-coordinator/src/activity.rs` (new) | Stream-json line → `Activity` |
| `crates/weft-coordinator/src/state.rs` | Line buffering per job, activity and memory updates, relaying share and clean |
| `crates/weft-coordinator/src/api.rs` | `PUT /api/devices/{id}/share`, `POST /api/devices/{id}/clean`, serving `/shared/*.js` |
| `crates/weft-worker/src/clean.rs` (new) | Measure and clear caches |
| `crates/weft-worker/src/lib.rs` | Per-job memory in telemetry, applying remote share, handling `Clean` |
| `crates/weft-cli/src/agent_out.rs` (new) | Final result from a stream-json log, and a pretty printer |
| `crates/weft-cli/src/{main,mcp}.rs` | `group`/`parent`, `weft share`, `weft clean`, MCP results as text |
| `shared/agent-events.js` (new) | Pure parser: lines → transcript entries (no DOM) |
| `shared/loom.js`, `shared/loom.css` (new) | The Loom view, mounted by the desktop app and the dashboard |
| `shared/agent-events.test.mjs` (new) | `node --test` suite |
| `desktop/src-tauri/build.rs`, `desktop/ui/*` | Copy `shared/` into the UI and add the Loom nav item, memory bar and storage card |
| `dashboard/*` | Load `/shared/loom.js` and add the Loom nav item |
| `mobile/src/app/(tabs)/live.tsx`, `mobile/src/app/thread/[id].tsx`, `mobile/src/transcript.tsx` (new) | Live tab and transcript |
| `mobile/src/app/(tabs)/phone.tsx`, `mobile/modules/weft-worker/**` | Memory slider, Storage card, `--share-mem`, clean calls |
| `.github/workflows/ci.yml` | Run `node --test shared/` |

---

## Part A: Loom

### Task A1: Threads know their orchestrator

**Files:**
- Modify: `crates/weft-proto/src/lib.rs` (`JobSpec`, `Job`)
- Modify: `crates/weft-cli/src/mcp.rs`, `crates/weft-cli/src/main.rs`
- Test: `crates/weft-proto/src/lib.rs` tests, `crates/weft-cli/src/mcp.rs` tests

**Interfaces:**
- Produces:
  - `JobSpec.group: Option<String>`: the orchestrator session, e.g. `"mcp-DESKTOP-O90DPE1-8f3a"`.
  - `JobSpec.parent: Option<JobId>`: the job that spawned this one, from `WEFT_JOB_ID`.
  - `Job.activity: Option<Activity>`, where `pub struct Activity { pub now: String, pub tool: Option<String>, pub turns: u32, pub tokens: u64, pub cost_usd: Option<f64>, pub done: bool, pub at_ms: i64 }`.
  - `mcp::session_group() -> &'static str`: one value per `weft mcp` process.

- [ ] **Step 1:** Write the test `old_specs_without_group_still_parse`. Deserialize a v0.1.2 `JobSpec` JSON (no `group` or `parent`) and assert both are `None`. Also round-trip a spec with both set.
- [ ] **Step 2:** Write the test `mcp_jobs_carry_the_session_group`. Build the spec that `weft_spawn_agent` would submit, and assert `spec.group == Some(session_group().into())`. With `WEFT_JOB_ID=abc` set, also assert `spec.parent == Some("abc")`.
- [ ] **Step 3:** Run `cargo test -p weft-proto -p weft` and confirm both tests fail to compile or fail.
- [ ] **Step 4:** Add the fields and `Activity`.
  - `session_group()` uses `OnceLock`: `format!("mcp-{hostname}-{:04x}", random u16)`.
  - `weft run` and `weft agent` take `--group <name>` and set `parent` from `WEFT_JOB_ID`.
- [ ] **Step 5:** Run `cargo test -p weft-proto -p weft`. Expect PASS.
- [ ] **Step 6:** Commit: `proto, cli: jobs carry their orchestrator group and parent job`.

### Task A2: Agents speak in events

**Files:**
- Modify: `crates/weft-proto/src/agents.rs`

**Interfaces:**
- Produces:
  - `AgentDef.live_args: &'static [&'static str]`. For claude it is `&["--output-format", "stream-json", "--verbose"]`; for other agents `&[]` for now.
  - `build_args` inserts `live_args` after `pre_args` unless `extra` already contains `--output-format`.

- [ ] **Step 1:** Write the tests:
  - `claude_streams_events_by_default`: assert `build_args("claude", "hi", &[]) == ["-p", "--output-format", "stream-json", "--verbose", "--", "hi"]`.
  - `a_chosen_output_format_wins`: the existing case with `--output-format json` still yields `["-p", "--output-format", "json", "--", "hi"]`.
- [ ] **Step 2:** Run `cargo test -p weft-proto agents`. Expect the first to FAIL.
- [ ] **Step 3:** Implement as described in the Interfaces block.
- [ ] **Step 4:** Run `cargo test -p weft-proto`. Expect PASS.
- [ ] **Step 5:** Capture a real fixture.
  - Run `claude -p --output-format stream-json --verbose "list the files here, then write HELLO.md saying hi"` in a temp folder.
  - Save the output to `crates/weft-coordinator/tests/fixtures/claude-stream.jsonl` and copy it to `shared/fixtures/claude-stream.jsonl`.
  - Check by hand that it contains `"type":"system"`, `"assistant"` with a `tool_use`, `"user"` with a `tool_result`, and a final `"result"`.
- [ ] **Step 6:** Commit: `agents: claude jobs stream structured events`.

### Task A3: The coordinator knows what each agent is doing

**Files:**
- Create: `crates/weft-coordinator/src/activity.rs`
- Modify: `crates/weft-coordinator/src/state.rs` (`WorkerMsg::JobOutput` handler, around line 694)

**Interfaces:**
- Consumes: `Activity` (A1) and the fixture (A2).
- Produces:
  - `pub fn apply(a: &mut Activity, line: &str, now_ms: i64) -> bool`. It returns true when something visible changed.
  - `pub fn describe(tool: &str, input: &serde_json::Value) -> String`. It returns `"Editing README.md"`, `"Reading lib.rs"`, `"$ npm test"`, `"Searching for foo"` or `"Using <tool>"`.

- [ ] **Step 1:** Write the tests in `activity.rs`:
  - `fixture_ends_done_with_cost`: feed every fixture line, then assert `done`, `turns >= 1` and `cost_usd.is_some()`.
  - `edits_and_commands_read_plainly`: assert `describe("Edit", json!({"file_path":"/w/README.md"})) == "Editing README.md"` and `describe("Bash", json!({"command":"npm test"})) == "$ npm test"`.
  - `garbage_changes_nothing`: assert `!apply(&mut a, "not json", 1)`.
- [ ] **Step 2:** Write the test `activity_follows_output_split_mid_line` in `state.rs`.
  - Send one fixture line as two `JobOutput` chunks split mid-JSON.
  - Assert `job.activity.now` is set after the second chunk only.
- [ ] **Step 3:** Run `cargo test -p weft-coordinator activity`. Expect FAIL.
- [ ] **Step 4:** Implement.
  - Keep `HashMap<JobId, String>` of partial stdout lines, capped at 1 MiB per job: drop the partial line if exceeded.
  - Only parse a line starting with `{"type":"`.
  - Persist the job at most once a second while activity changes, and always on `done`.
  - Clear the buffer when the job finishes.
- [ ] **Step 5:** Run `cargo test -p weft-coordinator`. Expect PASS.
- [ ] **Step 6:** Commit: `coordinator: track each agent's current activity from its event stream`.

### Task A4: The CLI and MCP give answers, not raw events

**Files:**
- Create: `crates/weft-cli/src/agent_out.rs`
- Modify: `crates/weft-cli/src/mcp.rs` (`result()`), `crates/weft-cli/src/main.rs` (`logs`, `submit_and_follow`)

**Interfaces:**
- Produces:
  - `pub struct AgentResult { pub text: String, pub is_error: bool, pub turns: u32, pub cost_usd: Option<f64> }`
  - `pub fn final_result(log: &str) -> Option<AgentResult>`
  - `pub fn pretty_line(line: &str) -> Option<String>`. It returns `● Write(README.md)` or `  ⎿ …` styled text, and `None` for lines it hides, such as `system` init.

- [ ] **Step 1:** Write the tests:
  - `final_result_reads_the_fixture`: assert the text is non-empty and `!is_error`.
  - `plain_text_logs_have_no_result`: assert `final_result("hello\n") == None`.
  - `mcp_agent_result_is_the_answer`: the MCP `result()` for a finished claude job whose log is the fixture returns `"output"` equal to the fixture's `result` text, plus `"cost_usd"`.
- [ ] **Step 2:** Run `cargo test -p weft agent_out`. Expect FAIL.
- [ ] **Step 3:** Implement.
  - `weft logs` and `weft run`/`weft agent` print `pretty_line` output when stdout is a terminal.
  - `--raw` prints the events unchanged.
- [ ] **Step 4:** Run `cargo test -p weft` and `cargo clippy --workspace --all-targets -- -D warnings`. Expect PASS and clean.
- [ ] **Step 5:** Commit: `cli, mcp: agent results as text, events pretty-printed in the terminal`.

### Task A5: One transcript parser for every screen

**Files:**
- Create: `shared/agent-events.js` (ES module, no DOM), `shared/agent-events.test.mjs`
- Modify: `.github/workflows/ci.yml` (add `node --test shared/` to the mobile job)

**Interfaces:**
- Consumes: `shared/fixtures/claude-stream.jsonl` (A2).
- Produces: `export class Transcript { push(text: string): void; entries(): Entry[]; todos(): {text, done}[]; result(): {text, cost_usd, turns, is_error} | null }`. The entry kinds are:
  - `{ kind: "text", text }`
  - `{ kind: "call", id, tool, title, input }`
  - `{ kind: "result", id, lines: string[], more: number, error: boolean }`
  - `{ kind: "diff", file, lines: {op: "+"|"-"|" ", text}[] }`
  - `{ kind: "raw", text }`

- [ ] **Step 1:** Write the tests:
  - `fixture_builds_calls_results_and_a_final_answer`
  - `plain_lines_become_text_events`: `push("npm WARN x\n")` gives `[{kind:"raw", text:"npm WARN x"}]`.
  - `long_tool_results_are_folded`: a 5000-line result gives `lines.length === 40` and `more === 4960`.
  - `results_pair_with_calls_across_chunks`: push the fixture in 7-byte chunks and assert the same entries as one push.
  - `edits_become_diffs`: an `Edit` call with `old_string`/`new_string` gives a `diff` entry.
- [ ] **Step 2:** Run `node --test shared/`. Expect FAIL.
- [ ] **Step 3:** Implement. Keep partial-line buffering, and match `tool_result.tool_use_id` to the call's `id`.
- [ ] **Step 4:** Run `node --test shared/`. Expect PASS.
- [ ] **Step 5:** Commit: `shared: agent transcript parser with tests`.

### Task A6: Loom in the desktop app (Windows, macOS, Linux)

**Files:**
- Create: `shared/loom.js`, `shared/loom.css`
- Modify: `desktop/src-tauri/build.rs` (copy `shared/*.js|css` into `desktop/ui/shared/`, and git-ignore that folder), `desktop/ui/index.html`, `desktop/ui/app.js` (nav item "Loom", default view while any agent runs)

**Interfaces:**
- Consumes: `Transcript` (A5), `Job.activity`/`group`/`parent` (A1, A3).
- Produces: `export function mountLoom(root: HTMLElement, io: { getJson(path): Promise<any>, onEvent(cb): () => void }): () => void`. It returns an unmount function. The desktop passes its `api` command and the dashboard passes `fetch`.

- [ ] **Step 1:** Write the test `tree_groups_threads_by_group_and_parent` in `shared/agent-events.test.mjs`. Test the exported pure helper `buildTree(jobs)` with three phone jobs in group `g` and one orchestrator. Assert one root with three children, sorted by `created_ms`.
- [ ] **Step 2:** Run `node --test shared/`. Expect FAIL.
- [ ] **Step 3:** Implement `buildTree` and `mountLoom`:
  - lanes rail, thread tree, transcript pane (`.term` styles), switcher strip, ⊞ split into 2 or 4 panes;
  - keys `Ctrl+1…9` and `Ctrl+Tab`;
  - logs load with `?after=` paging from seq 0, then live chunks from `/api/events`.
- [ ] **Step 4:** Run `node --test shared/` and `cd desktop/src-tauri && cargo build --release`. Expect PASS and a successful build.
- [ ] **Step 5:** Manual check. Start the desktop app, submit two `weft agent claude` jobs, and open Loom. Confirm:
  - both threads are listed;
  - the transcript updates live;
  - `Ctrl+2` switches;
  - split shows both.
  Take a screenshot.
- [ ] **Step 6:** Commit: `desktop: Loom, live agent threads across devices`.

### Task A7: Loom in the web dashboard

**Files:**
- Modify: `crates/weft-coordinator/src/api.rs` (serve `/shared/agent-events.js`, `/shared/loom.js` and `/shared/loom.css` via `include_str!("../../../shared/…")` with `Content-Type: text/javascript`), `dashboard/index.html`, `dashboard/app.js`

- [ ] **Step 1:** Write the test `dashboard_serves_the_shared_scripts_under_the_csp` in `crates/weft-coordinator/tests/http.rs`. GET `/shared/loom.js` and assert 200, `text/javascript` and `nosniff`. Also assert the existing no-inline-script test still passes.
- [ ] **Step 2:** Run `cargo test -p weft-coordinator --test http`. Expect FAIL.
- [ ] **Step 3:** Implement the routes and mount Loom from `dashboard/app.js`.
- [ ] **Step 4:** Run `cargo test -p weft-coordinator`. Expect PASS. Then check by hand in a browser.
- [ ] **Step 5:** Commit: `dashboard: Loom`.

### Task A8: Live tab on the phone

**Files:**
- Create: `mobile/src/app/(tabs)/live.tsx`, `mobile/src/app/thread/[id].tsx`, `mobile/src/transcript.tsx`
- Modify: `mobile/metro.config.js` (add `watchFolders: [path.resolve(__dirname, "../shared")]`), `mobile/src/app/(tabs)/_layout.tsx`, `mobile/src/types.ts` (add `group`, `parent`, `activity`, `mem_now_mb`, `changes`)

**Interfaces:**
- Consumes: `Transcript` from `../../shared/agent-events.js`, and `buildTree`.

- [ ] **Step 1:** Implement.
  - The Live tab shows the tree as cards: device badge, `activity.now`, elapsed time, cost.
  - A thread screen renders `Transcript.entries()` in monospace, with horizontal swipe to the next thread.
  - It polls only while focused.
- [ ] **Step 2:** Run `cd mobile && npx tsc --noEmit && npx eslint .`. Expect clean.
- [ ] **Step 3:** Manual check. Build the APK and confirm the Live tab shows the README demo threads from the phone.
- [ ] **Step 4:** Commit: `mobile: Live tab with agent threads and transcripts`.

---

## Part B: Memory

### Task B1: Every job's memory, live

**Files:**
- Modify: `crates/weft-proto/src/lib.rs` (`WorkerMsg::Telemetry`, `Resources`), `crates/weft-worker/src/lib.rs` (around `jobs_mem_mb()`, line 511), `crates/weft-coordinator/src/state.rs`

**Interfaces:**
- Produces:
  - `Telemetry.jobs_mem: Vec<JobMem>`, where `pub struct JobMem { pub job_id: JobId, pub mem_mb: u64 }`.
  - `Resources.weft_mem_mb: u64`: the worker process itself.
  - `Job.mem_now_mb: Option<u64>`: set while the job runs, cleared when it ends.

- [ ] **Step 1:** Write the test `telemetry_sets_each_running_jobs_memory` in `crates/weft-coordinator/src/state.rs`. A telemetry message with `jobs_mem: [{j1, 312}]` gives `job(j1).mem_now_mb == Some(312)`, and a finished job gives `None`.
- [ ] **Step 2:** Write the test `old_telemetry_without_jobs_mem_parses` in `weft-proto`.
- [ ] **Step 3:** Run `cargo test -p weft-proto -p weft-coordinator`. Expect FAIL.
- [ ] **Step 4:** Implement. The worker already sums job memory by member pids, so report the per-job numbers it computes.
- [ ] **Step 5:** Run `cargo test --workspace`. Expect PASS.
- [ ] **Step 6:** Commit: `worker, coordinator: report each running job's memory and Weft's own`.

### Task B2: Set another device's memory limit

**Files:**
- Modify: `crates/weft-proto/src/lib.rs` (`CoordMsg::SetShare { share: Share }`, `DeviceInfo.remote_share: bool` defaulting to `true`), `crates/weft-worker/src/lib.rs` (handle `SetShare` through `reconfigure`, persist `data_dir/share.json`, and the `--no-remote-share` flag), `crates/weft-coordinator/src/api.rs`, `crates/weft-cli/src/main.rs` (`weft share <device> --mem 2G [--cpus N] [--disk 20G] [--no-limit]`)

**Interfaces:**
- Produces: `PUT /api/devices/{id}/share` with body `Share`.
  - Admin only.
  - 409 `{"error":"this device doesn't allow changes from other devices"}` when `remote_share == false`.
  - 400 when `mem_mb < 256` or `mem_mb > mem_total_mb`.

- [ ] **Step 1:** Write the tests in `crates/weft-worker/tests/cluster.rs`:
  - `a_share_change_from_the_api_reaches_the_worker_and_survives_a_restart`
  - `lowering_the_limit_never_kills_running_jobs`: run a 300 MB stress job, set `mem_mb = 256`, and assert the job still succeeds and a new job waits with a reason containing "limit".
  - `a_device_that_refuses_remote_changes_returns_409`
- [ ] **Step 2:** Write the test `only_admins_change_shares` in `crates/weft-coordinator/tests/http.rs`.
- [ ] **Step 3:** Run `cargo test -p weft-worker --test cluster share` and `cargo test -p weft-coordinator --test http`. Expect FAIL.
- [ ] **Step 4:** Implement.
- [ ] **Step 5:** Run `cargo test --workspace`. Expect PASS.
- [ ] **Step 6:** Commit: `share: change a device's memory, CPU and disk limits from another device`.

### Task B3: Memory slider on the phone

**Files:**
- Modify: `mobile/modules/weft-worker/android/src/main/java/dev/weft/worker/WeftWorkerModule.kt` and `WeftWorkerService.kt` (`start(..., shareMemMb: Double)`, which passes `--share-mem <n>M` when above 0, plus `--no-remote-share` when the toggle is off), `mobile/modules/weft-worker/index.ts`, `mobile/src/app/(tabs)/phone.tsx`

- [ ] **Step 1:** Implement.
  - Presets 512 MB, 1 GB, 2 GB, 3 GB and No limit, stored in the existing `weft-share-settings`.
  - A change restarts the worker through the existing `change()` path; running jobs survive a reconnect.
  - Add the toggle "Let my other devices change this".
- [ ] **Step 2:** Run `cd mobile && npx tsc --noEmit && npx eslint .`. Expect clean.
- [ ] **Step 3:** Manual check. Set 1 GB on the phone and confirm the desktop's device list shows schedulable ≤ 1 GB within 10 s.
- [ ] **Step 4:** Commit: `mobile: choose how much memory this phone gives Weft`.

### Task B4: The memory bar, everywhere

**Files:**
- Create: `shared/memory-bar.js`. It exports `segments(device, jobs) -> {label, mb, kind: "other"|"weft"|"job"|"free"|"reserve"}[]`, and `renderMemoryBar(el, segments)` for the desktop and dashboard.
- Modify: `desktop/ui/app.js` (this computer's card and the device page), `dashboard/app.js` (device detail), `mobile/src/app/device/[id].tsx` and `phone.tsx` (RN bar from `segments`), `crates/weft-cli/src/main.rs` (`weft devices` gains a `WEFT` column).

- [ ] **Step 1:** Write the tests `segments_add_up_to_total_memory` and `over_the_limit_is_flagged` in `shared/memory-bar.test.mjs`.
  - For the first: segments' `mb` sum to `mem_total_mb`, with jobs labelled by `spec.name` or the agent's kind.
  - For the second: when the jobs' memory exceeds `share.mem_mb`, `segments` marks `over: true`.
- [ ] **Step 2:** Run `node --test shared/`. Expect FAIL.
- [ ] **Step 3:** Implement. The job rows also show "312 MB now · peak 401 MB · limit 600 MB".
- [ ] **Step 4:** Run `node --test shared/` and `cd mobile && npx tsc --noEmit`. Expect PASS.
- [ ] **Step 5:** Commit: `memory bar: where each device's memory goes, on desktop, web and phone`.

---

## Part C: Storage

### Task C1: The worker measures and clears its cache

**Files:**
- Create: `crates/weft-worker/src/clean.rs`
- Modify: `crates/weft-worker/src/main.rs` (subcommand `clean [--what workspaces,snapshots,box-packages,box-tmp] [--dry-run] [--json]`)

**Interfaces:**
- Produces:
  - `pub enum CleanKind { Workspaces, Snapshots, BoxPackages, BoxTmp }`, with serde `kebab-case`.
  - `pub struct CleanItem { pub kind: CleanKind, pub mb: u64, pub in_use: bool }`
  - `pub fn measure(data_dir: &Path, box_root: Option<&Path>, running: &HashSet<String>, box_busy: bool) -> Vec<CleanItem>`
  - `pub fn clean(…same…, kinds: &[CleanKind], dry_run: bool) -> CleanReport`, where `pub struct CleanReport { pub freed_mb: u64, pub skipped: Vec<String> }`.
  - The box paths are relative to the rootfs:
    - `var/cache/apt/archives/*.deb`
    - `var/lib/apt/lists/*`, keeping `lock` and `partial/`
    - `root/.npm/_cacache`
    - `root/.cache/pip`
    - `tmp/*`

- [ ] **Step 1:** Write the tests:
  - `finished_workspaces_go_running_ones_stay`
  - `box_caches_are_skipped_while_a_box_job_runs`
  - `a_symlink_out_of_the_box_is_never_followed`: `root/.npm/_cacache -> <outside dir>`; after cleaning, the outside files still exist (`#[cfg(unix)]`).
  - `dry_run_measures_without_deleting`
- [ ] **Step 2:** Run `cargo test -p weft-worker clean`. Expect FAIL.
- [ ] **Step 3:** Implement. Reuse `workspaces::sweep` for folders and `linuxbox::crosses_symlink` for box paths.
- [ ] **Step 4:** Run `cargo test -p weft-worker` and clippy. Expect PASS and clean.
- [ ] **Step 5:** Commit: `worker: measure and clear Weft's cache, box package caches included`.

### Task C2: Clear another device's cache

**Files:**
- Modify: `crates/weft-proto/src/lib.rs` (`CoordMsg::Clean { request_id: String, kinds: Vec<CleanKind>, dry_run: bool }` and `WorkerMsg::CleanReport { request_id, items: Vec<CleanItem>, report: CleanReport }`; move `CleanKind`, `CleanItem` and `CleanReport` into the protocol, with `clean.rs` re-using them), `crates/weft-coordinator/src/{state,api}.rs`, `crates/weft-cli/src/main.rs` (`weft clean <device> [--what …] [--dry-run]`)

**Interfaces:**
- Produces: `POST /api/devices/{id}/clean` with body `{kinds, dry_run}`.
  - Admin only.
  - Waits up to 30 s for the report, and returns 504 with "the device didn't answer" otherwise.

- [ ] **Step 1:** Write the tests:
  - `cleaning_through_the_api_frees_a_finished_workspace` in `crates/weft-worker/tests/cluster.rs`
  - `only_admins_clean` in `crates/weft-coordinator/tests/http.rs`
- [ ] **Step 2:** Run them. Expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `cargo test --workspace`. Expect PASS.
- [ ] **Step 5:** Commit: `clean: clear a device's cache from another device or the CLI`.

### Task C3: The Storage card

**Files:**
- Modify:
  - `mobile/modules/weft-worker/android/.../WeftWorkerModule.kt`: `AsyncFunction("cleanPreview")` and `AsyncFunction("clean") { kinds: List<String> }`, which run the bundled worker binary's `clean --json`. `clean` also deletes `context.cacheDir`.
  - `mobile/modules/weft-worker/index.ts`
  - `mobile/src/app/(tabs)/phone.tsx`: the Storage card.
  - `desktop/ui/app.js`: the Storage card for this computer, plus a "Clear cache" button on other devices' pages using C2.
  - `dashboard/app.js`: a "Clear cache" button on the device page.

- [ ] **Step 1:** Implement.
  - Rows from `cleanPreview`, each with its size and a Clear button, and a "Clear all caches" button.
  - The confirmation states the MB to be freed.
  - "In use" rows are disabled, with the reason shown.
  - After clearing, show "Freed 412 MB".
- [ ] **Step 2:** Run `cd mobile && npx tsc --noEmit && npx eslint .` and `cd desktop/src-tauri && cargo build --release`. Expect clean.
- [ ] **Step 3:** Manual check on the phone. Run `apt-get install -y python3` in the box; Storage then shows the box package cache above 0 MB. Clear it, and it drops to about 0 while `python3` still works.
- [ ] **Step 4:** Commit: `storage card: clear Weft's cache on the phone, desktop and web`.

---

## Part D: Terminals for any agent

Loom must not depend on one agent's output format. Every thread gets two tabs:
- **Terminal:** raw output with ANSI colours, for any job (Codex, OpenCode, a build, anything).
- **Events:** shown when an adapter recognises the stream. Claude's stream-json adapter is the first; Codex and others are added to the adapter registry later.

A job can also run **inside a pseudo-terminal** (`pty: true`), so full-screen TUIs work and the owner can type into it from any screen.

### Task D1: Generic terminal rendering and adapters

**Files:** `shared/ansi.js` (new), `shared/agent-events.js` (the A5 owner adds `adapters`), `shared/loom.js` (the Terminal tab)

**Interfaces:**
- `export function ansiToSpans(text: string) -> {text, fg, bg, bold, dim, italic, underline}[][]`:
  - lines of styled spans;
  - handles SGR 16, 256 and truecolour codes, `\r` overwrites, `\b`, and line erase `\x1b[K`;
  - drops other CSI and OSC sequences.
- `export const adapters = [{ name: "claude", detect(firstLines) -> bool, Transcript }]`. With no adapter match, Loom opens the Terminal tab.
- Tests: `colours_and_bold_survive`, `carriage_return_overwrites_the_line`, `unknown_escape_sequences_are_dropped`.

### Task D2: Jobs in a pseudo-terminal, with input

**Files:**
- `crates/weft-proto/src/lib.rs`:
  - `JobSpec.pty: Option<PtySize { cols: u16, rows: u16 }>`
  - `CoordMsg::JobInput { job_id, data: String }`
  - `CoordMsg::JobResize { job_id, cols, rows }`
- `crates/weft-worker/src/pty.rs` (new, `portable-pty` crate: ConPTY on Windows, openpty elsewhere, including Android and the Linux box)
- `crates/weft-worker/src/exec.rs`
- `crates/weft-coordinator/src/{state,api}.rs`: `POST /api/jobs/{id}/input` and `POST /api/jobs/{id}/resize`, for admin or client tokens; 409 when the job isn't running or has no pty.
- `crates/weft-cli/src/attach.rs` (new):
  - `weft attach <id>` puts the local terminal in raw mode, forwards keystrokes and window size, and prints output live.
  - `Ctrl-] d` detaches.
  - `weft run --pty` / `weft agent --pty` attach right away.

**Details:**
- PTY output goes out as `Stream::Stdout` chunks. The worker decodes UTF-8 incrementally, so a character split across reads is never mangled.
- Box jobs run proot inside the PTY.

**Tests:**
- `a_pty_job_sees_a_terminal`: cluster test; `python -c` or `cmd /c` checks `isatty`. On Windows, assert the ConPTY output contains the echoed input.
- `input_reaches_a_running_pty_job`: `cat` or `findstr` echoes a line sent through the API.
- `input_to_a_job_without_pty_is_409`
- `utf8_split_across_reads_is_intact`

### Task D3: Interactive terminal in the apps

**Files:**
- `shared/vendor/xterm/` (xterm.js and its fit addon, MIT, vendored with their LICENSE files, no CDN)
- `shared/terminal.js` (new): `export function mountTerminal(el, { jobId, io: { getJson, postJson, onEvent } }) -> () => void`
- Desktop and dashboard: Loom's Terminal tab uses `mountTerminal` when `job.spec.pty`; otherwise it uses read-only `ansiToSpans`.
- Mobile: the thread screen's Terminal tab renders `ansiToSpans`, plus an input bar ("Send", plus Ctrl-C, Tab, ↑, ↓ and Esc keys) posting to `/input`.

Typing into a job is allowed only for its owner's tokens (admin or client). Worker tokens get 403.

---

## Order and demo

1. **First demo:** A1 → A5, then A6, the desktop Loom. Demo it by running the README orchestrator with three phone agents.
2. **Memory:** B1 → B4. The phone slider and memory bar make phone limits visible before more agents land there.
3. **Storage:** C1 → C3.
4. **Web and phone Loom:** A7 and A8.
5. **Terminals:** D1 → D3, wired into Loom after A6.

**Later, separate plans:**
- Phone notifications when a thread finishes.
- Codex and OpenCode event formats in `live_args`.
