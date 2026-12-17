# Electron, a Plane-style desktop UI, and resumable sessions

**Goal:** the desktop app moves to Electron over a background daemon (`weftd`), gets a new UI in the design language
of Plane (plane.so), and lets people manage coding sessions: see them, read a summary, and continue one that stopped.

**Builds on:** `plan.md` (Tauri to Electron + daemon; phases 1 to 3 here, packaging/signing/cut-over later).

**Workstreams** (one agent each, own worktree and branch, merged in this order: W4, W1, W2, W3):

| | Workstream | Touches |
|---|---|---|
| W1 | `weft-runtime` crate + `weftd` daemon with the control API | `crates/weft-runtime`, `crates/weft-daemon`, `desktop/src-tauri` (uses the crate), root `Cargo.toml` |
| W2 | Electron shell | `desktop/electron/` only |
| W3 | New UI (React) | `desktop/ui/`, `desktop/src-tauri/tauri.conf.json`, `desktop/src-tauri/build.rs`, `.github/workflows/*` (UI build step) |
| W4 | Sessions: capture, summary, continue | `crates/weft-proto`, `crates/weft-worker`, `crates/weft-coordinator`, `crates/weft-cli` |

## Global constraints

- No code, CSS, icons or assets copied from `plane/` (AGPL-3.0). Take the design language only: layout, density,
  patterns. Icons: `lucide-react` (ISC). Agent brand marks: `@lobehub/icons-static-svg` (MIT), else a plain monogram.
- Every new protocol/API field is optional (`#[serde(default, skip_serializing_if = ...)]`) so v0.1.3 peers keep working.
- Keep the app id `dev.weft.desktop` and the data folder (`%APPDATA%\dev.weft.desktop`, `~/Library/Application Support/dev.weft.desktop`, `~/.local/share/dev.weft.desktop`).
- Memory is tight on the dev laptop: build with `-j 2`, run only the tests you touched, never two cargo builds at once.
- Commits: small and granular, imperative subject, **no `Co-Authored-By` trailer**.
- Copy rules for UI text: plain words, sentence case, no em dashes, no exclamation marks.

## Interfaces

### W4 → W3, W1: sessions

Proto (`weft-proto`):

```rust
// JobSpec, new optional fields
pub continues: Option<String>,        // job id this job continues (same device, same workspace)
pub resume_session: Option<String>,   // agent session id to resume; set by the coordinator, not by clients

// Job, new optional fields
pub agent_session: Option<String>,    // captured from the agent's output
pub summary: Option<JobSummary>,

pub struct JobSummary {
    pub text: String,                 // the agent's final message, at most 2000 chars
    pub turns: Option<u32>,
    pub cost_usd: Option<f64>,
    pub files_changed: Option<u32>,
    pub added: Option<u32>,
    pub removed: Option<u32>,
}
```

`agents.rs`: `pub fn resume_args(kind: &str, session: &str) -> Option<Vec<String>>`: claude `["--resume", id]`;
codex `exec resume <id>` (verify against `codex exec --help`); others `None`. When `None`, the coordinator prepends
the parent's summary to the prompt instead: `"Earlier in this session:\n<summary>\n\nNow: <prompt>"`.

Capture (coordinator, next to `activity.rs`): claude stream-json `{"type":"system","subtype":"init","session_id"}`
and `{"type":"result","result","num_turns","total_cost_usd"}`; codex JSON events if present. Diff numbers come from
the existing changes record.

Worker: a job with `continues: Some(parent)` runs in the parent's workspace directory. If that directory is gone,
the job fails with `the workspace of <parent> is gone from this device (cleaned?)`. `weft clean` must not delete a
workspace whose session is the newest in its chain for 24 h.

HTTP:
- `POST /api/jobs/{id}/continue` body `{ "prompt": string, "timeout_secs"?: number }` → `201` new `Job`, pinned to the
  parent's device. `404` unknown job; `409` if the parent is still running or is not an agent job.
- `GET /api/sessions?limit=50` → `Session[]`, newest activity first:
  ```json
  { "id": "<root job id>", "title": "<first prompt, 120 chars>", "agent": "claude", "device_id": "...",
    "device_name": "desktop", "state": "<state of the newest job>", "jobs": ["<oldest>", "...", "<newest>"],
    "started_at": "...", "updated_at": "...", "summary": JobSummary | null, "resumable": true, "group": "..." | null }
  ```
  `resumable` = newest job is finished (any end state), its device is known, and (native resume available or a summary exists).

CLI: `weft continue <id> "<prompt>"`, `weft sessions`. MCP: `weft_continue { job_id, prompt }`, `weft_sessions {}`.

### W1 → W2: the control API

`weftd` (binary of `crates/weft-daemon`): `weftd run` (default), `weftd install | uninstall | status`.
On start it binds `127.0.0.1:0` and writes `<data-dir>/control.json` (owner-only):
`{ "port": 51234, "token": "<32 random bytes, hex>", "pid": 1234, "version": "0.1.3", "protocol": 1 }`.
Single instance: if a live daemon already owns `control.json`, exit 0.

Every request needs `Authorization: Bearer <token>`; reject non-loopback `Host`/`Origin`.

| Tauri command today | Control endpoint | Body / response |
|---|---|---|
| `state` | `GET /control/state` | same JSON `state` returns today |
| `host_here` | `POST /control/host` | same args/return as the command |
| `join` | `POST /control/join` | same |
| `leave` | `POST /control/leave` | same |
| `set_sharing` | `POST /control/sharing` | same |
| `api` | `POST /control/api` | same (proxied to the coordinator with the stored token) |
| `autostart_get` / `autostart_set` | `GET` / `POST /control/service` | `{ "enabled": bool }` |
| (new) | `GET /control/version` | `{ "version", "protocol": 1 }` |

`open_url` stays in Electron main. The Tauri app keeps working by calling `weft-runtime` directly.

### W2 → W3: the renderer bridge

Preload exposes exactly one function: `window.weft.invoke(cmd: string, args?: object): Promise<unknown>`, with
`cmd` in the allowlist `state, host_here, join, leave, set_sharing, api, autostart_get, autostart_set, open_url`.
Same names and argument shapes as the Tauri commands, so the UI has one transport:

```ts
export const invoke = (cmd: string, args?: object) =>
  window.weft ? window.weft.invoke(cmd, args) : window.__TAURI__.core.invoke(cmd, args);
```

Electron loads the UI from `app://weft/` mapped to `desktop/ui/dist` (dev and packaged).

## W1: runtime + daemon

1. Move `desktop/src-tauri/src/runtime.rs` (and its tests) into `crates/weft-runtime`; the Tauri app depends on it and
   behaves the same. Commit.
2. `crates/weft-daemon`: `weftd run` hosts the runtime and serves the control API above (axum). Commit.
3. `weftd install | uninstall | status`: per-user service (Windows Scheduled Task at logon, macOS LaunchAgent,
   `systemd --user`). Reuse the templates in `packaging/`. Commit.
4. Tests: control API auth (missing/wrong token → 401, non-loopback Host → 403), state round trip, single instance.

## W2: Electron shell

`desktop/electron/`: `package.json` (electron 45.x pinned exact, electron-builder, typescript, esbuild),
`src/main.ts`, `src/preload.ts`, `electron-builder.yml`.

- Window 1280×820, min 960×640, `titleBarStyle: hidden` with native controls overlay; `contextIsolation`, `sandbox`,
  no node integration; deny `will-navigate` and new windows; CSP from `tauri.conf.json`.
- Attach-or-spawn: read `control.json`, `GET /control/version`; else spawn `weftd run` (packaged: `resources/weftd`;
  dev: `../../target/{release,debug}/weftd`) and wait up to 10 s.
- `open_url` via `shell.openExternal` with the allowlist from the Tauri `allowed_url`.
- Single instance, tray (Open, Sharing on/off, Quit window; the daemon keeps running), closing the window keeps the
  daemon.
- `npm run dev` builds main/preload with esbuild and starts Electron against `desktop/ui/dist`.
- Commits: shell + bridge; daemon attach/spawn; tray + single instance; electron-builder config.

## W3: the Plane-style UI

`desktop/ui` becomes Vite + React 19 + TypeScript + Tailwind CSS 4 + `lucide-react`, output `desktop/ui/dist`.
`shared/*.js` (Loom, terminal, memory bar, agent events) are imported as ES modules, not copied.
Point `tauri.conf.json` `frontendDist` at `../ui/dist`; drop the shared-file copy from `build.rs`; add
`npm ci && npm run build` in `desktop/ui` before every Tauri build in the workflows.

Design language (Plane's, rebuilt from scratch):
- App shell: left sidebar 248 px, collapsible. Top: network switcher (network name, this device). Nav: Home,
  Sessions, Jobs, Devices, Loom, Schedules; bottom: Settings, help. Each page has a 52 px header with breadcrumbs,
  a view switcher (List / Board), filters and display options, and a primary action.
- Lists are dense rows (36 to 40 px): id in mono, state icon, title, then property chips on the right (agent with
  brand icon, device, memory, duration). Group by state with collapsible group headers and counts.
- Board view: columns by state (Queued, Running, Finished, Failed).
- Peek panel: clicking a row opens a right side panel (~45% width) with tabs: Summary, Transcript (Loom), Terminal,
  Changes (diff), Details. Full-page view on double click.
- Command palette on Ctrl/Cmd+K: go to, run a command, start an agent, continue a session, pair a device.
- Neutral black-and-white palette in light and dark (follow the system, switch in Settings), 13 px base, Inter-like
  system font, thin 1 px borders, subtle hover fills, 6 px radii.

Pages:
- **Home:** greeting, network health strip (devices online, free memory, running jobs), recent sessions, quick actions.
- **Sessions:** the W4 sessions list; peek shows summary, transcript, changes and a composer: "Continue this session"
  (calls `/api/jobs/{newest}/continue`). Non-resumable sessions explain why.
- **Jobs**, **Devices** (memory bar, sharing, memory limit, storage clean, drain), **Loom** (`shared/loom.js`),
  **Schedules**, **Settings** (this device: sharing, battery, memory share, storage, start at login; network: add a
  device, leave).
- **Onboarding** stays: Start a network here / Join a network.
- Starting work: "New session" modal (agent picker with icons, device or Auto, repo, prompt) and "Run command".

Everything the current UI does must still work (compare with today's `desktop/ui/app.js`).

## Review focus

1. A session continued after `weft clean` removed its workspace: clear error, no silent fresh start.
2. Two continues racing on the same session: the second gets `409` while the first is queued or running.
3. Electron opened while an older daemon (protocol mismatch) is running: tell the user and offer to restart it.
4. The window closed for hours: jobs keep running; reopening attaches without a second daemon.
5. A huge transcript (thousands of events) in the peek panel stays responsive (virtualize or cap).
