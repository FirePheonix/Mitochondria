# Ideas and user problems (December 2026)

What people who run coding agents and jobs across their own machines complain
about, and what Mitochondria could do about each. Items already on
[roadmap.md](roadmap.md) are marked *(roadmap)*. Sources are at the end.

## What users struggle with

| Problem people report | What Mitochondria has today | Gap |
|---|---|---|
| Two or three Claude Code sessions on a 16 GB laptop run it out of memory; CPU and I/O also bottleneck. | Worst-fit placement by memory across devices. | None for placement. CPU-heavy agents (builds, tests) could also ask for `cpu`. |
| Parallel agents in one checkout overwrite each other's files; worktrees only move the conflict to merge time. | Every job gets a fresh clone. | **The agent's changes stay on the remote device.** Nothing brings the diff back, and the workspace is deleted after 24 h. |
| Review, not writing, is the bottleneck: several branches to inspect, duplicated work across agents. | Nothing. | A per-job diff with stats, so a reviewer can read and apply each one. |
| Headless agents stall on permission prompts, or a denied edit still exits 0 "success" without touching a file. | `claude -p`, `codex exec` with no permission flags. | A clear permission preset per agent, and a "changed nothing" warning. |
| Sessions die when the laptop sleeps or the phone locks; people use tmux, Tailscale and ntfy hooks to cope. | Jobs survive worker reconnects and move off lost devices; webhook alerts. | Done-or-failed push notifications on the phone app; "agent needs input" is not detectable yet. |
| Self-hosted runners fill their disks, die silently, and pile all work on one machine while another sits idle. | Disk budget for workspaces, offline detection, worst-fit spreading. | Disk free is not a placement input; no "worker died" alert distinct from "device offline". |
| Android kills Termux children (phantom process killer, signal 9). | App worker as a foreground service; Termux wake-lock. | The Termux installer could detect Android 12+ and print the developer-options/adb fix. |
| Someone picks up the spare laptop mid-build. | Pause/resume, drain. | Auto-pause on user activity *(roadmap: scheduling by idleness)*. |

## Feature list

### 1. Bring the work back (highest value)
- ~~**`mito diff <job>` and `mito apply <job>`**~~ (done): when a job ran in a git
  workspace, the worker captures the change at the end (commits made since the
  clone, plus uncommitted and new files) as a patch. The coordinator stores it
  and the CLI prints or applies it locally. MCP returns a short stat so an
  orchestrating agent can decide what to merge.
- **Push to a branch**: `--push-branch mito/<job>` pushes the agent's commit
  to the remote, ready for a pull request.
- **Run from your local checkout**: `mito agent claude "…" --here` bundles the
  current repo (including unpushed commits) instead of requiring a public URL.
- **Download files**: `mito files <job> [path]` for build artifacts *(roadmap: result files)*.

### 2. Agents that run unattended safely
- **Permission presets**: `--allow edits|all` mapped to each agent's flags
  (`--permission-mode acceptEdits` / `--dangerously-skip-permissions` for
  Claude, `--full-auto` for Codex), refused unless the device opts in.
- ~~**"Changed nothing" warning**~~ (done): an agent job in a git workspace that exits 0
  with an empty diff is flagged, catching silent permission denials.
- **Follow-up prompts in the same workspace** *(roadmap: agent sessions)*:
  `mito agent --continue <job> "now add tests"`.
- **Fan-out**: `mito agent claude "…" --repo … --times 3` runs the same task on
  three devices and shows the three diffs side by side, best-of-N style.

### 3. Reliability of the CLI and MCP server (bugs from the audit, all fixed)
- `mito logs` and `mito logs -f` read only the first 1,000 chunks.
- Ctrl-C in `mito run` leaves the remote job running.
- A dropped event stream ends `mito run` with exit 2 instead of reconnecting.
- MCP handles one request at a time, so a 120 s `mito_run` blocks `mito_cancel`.
- Addresses: `https://host` gets `:7070`, IPv6 is not bracketed.
- `mito pair` with a worker code overwrites the saved client login.
- Ids go into URLs unencoded.

### 4. Placement and capacity
- Disk free as a placement input (`disk_mb` is already in the spec).
- Prefer the device that already has the repo cloned (warm cache): keep a
  bare mirror per repo and clone from it.
- Per-agent concurrency caps per device (one account's rate limit is shared
  by every session on it).
- Auto-pause when the device's owner is active *(roadmap)*.

### 5. Notifications and phone
- Push notifications in the phone app for job finished, failed, or queued too
  long, using the existing alert engine.
- Termux installer: detect Android 12+ and explain the phantom process killer fix.
- iPhone control app *(roadmap)*.

### 6. Security and networking
- TLS with certificate pinning, invite keys *(roadmap)*.
- Per-token device allowlists: a client token that can only use some devices.
- Audit log of who submitted what *(roadmap: teams)*.

## Sources

- How many Claude Code sessions can you run: https://dev.to/amitrix/how-many-claude-code-sessions-can-and-should-you-run-simultaneously-72k
- Three parallel sessions overwrote each other: https://dev.to/kenimo49/i-ran-3-claude-code-sessions-in-parallel-for-8-hours-they-overwrote-each-others-context-twice-4bba
- Parallel agent conflicts and review: https://flaviocopes.com/parallel-agent-conflicts/
- Headless permission stalls: https://claudeissues.com/issue/64271-claude-bg-code-writing-sessions-stall-on-permission-prompts-with-no-non-interact
- Denied permissions still exit 0: https://wmedia.es/en/tips/claude-code-dangerously-skip-permissions-silent-failure
- Notifications from Claude Code to a phone: https://dev.to/felipeelias/perfect-claude-code-notifications-setup-with-tailscale-and-ntfy-1ii1
- Remote Control limits: https://code.claude.com/docs/en/remote-control
- Self-hosted runners in a living room: https://dev.to/ianqqu/hit-github-actions-limits-too-many-times-so-i-self-hosted-the-ci-in-my-living-room-5gob
- Phantom process killer: https://github.com/agnostic-apollo/Android-Docs/blob/master/en/docs/apps/processes/phantom-cached-and-empty-processes.md
