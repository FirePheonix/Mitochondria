# Sign-in on devices and a clearer desktop app: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Devices report whether Claude is signed in, jobs skip devices that aren't, a private terminal signs a device in from the app with an animation that explains it, and the desktop app gets a rail, the Mitochondria identity, a first-run tour, dithered dot gradients and dark-first styling.

**Architecture:** Two new spec/telemetry fields (`Resources.signed_out`, `JobSpec.private`) flow worker → coordinator → scheduler → app. Private jobs keep output in memory only. The UI ports the landing site's pixel sprites and iso kit into `desktop/ui` and rebuilds the sidebar as a rail.

**Tech Stack:** Rust (mito-proto, mito-worker, mito-coordinator), React 19 + Tailwind 4 (desktop/ui), Electron.

**Spec:** `docs/superpowers/specs/2026-12-22-sign-in-and-desktop-polish-design.md`

## Global Constraints

- Only agent kinds leave the device for sign-in state; never file contents, paths or env values.
- Older workers/coordinators interoperate: new fields are `#[serde(default)]` and skipped when empty/false.
- Safety line copy, verbatim: "Your login is created on this device and stays there. This terminal isn't recorded."
- Scheduler reason, verbatim: "claude isn't signed in on this device; sign it in from Devices".
- No Co-Authored-By trailer on commits; fine-grained commits.
- Dark is the default theme; light still works.

## Review Focus

1. A worker that can't tell (macOS keychain only, unknown agent) must not block jobs: unknown ≠ signed out.
2. A private job's output must be readable while it runs (the terminal polls `/logs`) and gone after.
3. A private job's output must not appear in the network-wide event stream.
4. The tour must not reappear after it was skipped or finished.
5. The rail must keep every action the old sidebar had (network menu, new session, settings, theme, shortcuts, hide).

---

### Task S1: Proto fields

**Files:** Modify `crates/mito-proto/src/lib.rs`

**Interfaces — Produces:** `Resources.signed_out: Vec<String>`; `JobSpec.private: bool` (both `#[serde(default, skip_serializing_if = ...)]`).

- [ ] Test `older_messages_have_no_sign_in_or_private_fields`: `Resources` JSON without `signed_out` → empty; `JobSpec` JSON without `private` → false; a default spec serializes without `"private"`.
- [ ] Run, see it fail to compile/fail. Add fields; fix struct literals across crates. Run `cargo test -p mito-proto`. Commit.

### Task S2: Worker detects Claude sign-in

**Files:** Create `crates/mito-worker/src/signin.rs`; modify `lib.rs` (resources()).

**Interfaces — Produces:** `pub fn claude_signed_in(env: &dyn Fn(&str) -> Option<String>, home: Option<&Path>) -> bool`; `pub fn signed_out(installed: &[String]) -> Vec<String>` (real env/home; only `"claude"` is judged).

- [ ] Tests (temp dir as home): `an_api_key_counts`, `a_credentials_file_counts` (`.claude/.credentials.json`), `claude_config_dir_is_honoured`, `an_oauth_account_counts` (`.claude.json` containing `"oauthAccount"`), `nothing_means_signed_out`, `only_claude_is_judged` (`signed_out(["codex"])` is empty).
- [ ] Implement; in the worker's `resources()` set `r.signed_out`, re-evaluated at most every 10 s. Run worker lib tests. Commit.

### Task S3: Scheduler skips signed-out devices

**Files:** Modify `crates/mito-coordinator/src/scheduler.rs`

**Interfaces — Produces:** `pub fn signed_in(spec: &JobSpec, r: &Resources) -> Result<(), String>`, used in `place()` like `eligible`.

- [ ] Tests: `skips_a_device_where_claude_is_signed_out` (error equals the verbatim reason), `a_named_device_is_still_skipped`, `shell_jobs_ignore_sign_in`, `unknown_means_go` (empty `signed_out`).
- [ ] Implement; make the per-device pending reason include it. Coordinator lib tests. Commit.

### Task S4: Private jobs

**Files:** Modify `crates/mito-coordinator/src/state.rs` (JobOutput handling, `logs()`, exit), `api.rs` (event pump) as needed.

- [ ] Tests: `private_output_is_readable_while_running_and_never_stored` (logs() returns chunks; `db().logs` has none), `private_output_is_dropped_when_the_job_ends`, `private_output_stays_off_the_network_stream` (subscriber with no job filter gets no Log event for it; a job-filtered one does).
- [ ] Implement. Workspace tests. Commit.

### Task S5: Test network sign-in

**Files:** `scripts/docker-net/fake-claude`, `up.ps1`, `README.md`.

- [ ] `fake-claude` without `-p`: prints a sign-in link and "Paste code here:", reads a line, writes `~/.claude/.credentials.json` (mode 600), prints "Signed in". `up.ps1`: `-v mito-<name>-claude:/home/dev/.claude`. Live check: a container reports `signed_out: ["claude"]`, an agent job queues with the reason, a sign-in terminal via the API clears it. Commit.

### Task U1: Rail, logo, dark default

**Files:** Create `desktop/ui/src/components/Logo.tsx`; rewrite `Sidebar` in `components/layout.tsx`; `lib/theme.ts`; `styles.css`.

- [ ] Logo = the site's vector mark. Rail 56 px: logo (network menu), +, pages with badges, then help/theme/settings/hide. Tooltip labels. `read()` defaults to `"dark"` when nothing is stored. tsc; screenshots dark/light. Commit.

### Task U2: Pixel cast and the first-run tour

**Files:** Create `components/Pixel.tsx`, `lib/sprites.ts` (from the site), `components/Tour.tsx`; use in `App.tsx`, `device.tsx`, empty states.

- [ ] `lib/tour.check.ts`: `nextStep` / `tourDone` with storage stub (skipped → done; finished → done; fresh → step 0). Then Tour UI anchored to rail icons. Help replays it. Commit.

### Task U3: Dithered dot gradients and polish

**Files:** `styles.css`, `pages/Home.tsx`, `components/ui.tsx`.

- [ ] `.dither-dots` (dot grid masked by a gradient) on the rail and stage edges; stat tiles with a dotted gradient in their colour; ATP label on memory. Screenshots. Commit.

### Task U4: Sign-in dialog and animation

**Files:** Create `components/iso/kit.tsx` (port), `components/SignInScene.tsx`, `components/SignIn.tsx`; modify `lib/types.ts`, `lib/api.ts` (`openTerminal` gets `private`), `lib/mock.ts`, `components/device.tsx`, `pages/Devices.tsx`.

- [ ] `lib/signin.check.ts`: `needsSignIn(device, "claude")` true only when listed in `signed_out`. Then the dialog (steps, safety line, See more → scene + captions, Open sign-in terminal → private terminal, success when cleared). Mock: build-box signed out; mock pty job. Screenshots of each state. Commit.

### Task U5: Run it

- [ ] Build UI; start the desktop app (Electron + mitod) on this laptop; screenshot; leave it running for the user.
