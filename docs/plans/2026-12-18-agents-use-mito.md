# Agents use Mitochondria

Agents drive Mitochondria, rather than Mitochondria wrapping agents.
Any agent (Claude Code, Codex, Gemini CLI, OpenCode) calls mito's tools
over MCP, or the `mito` command. The agents mito starts on other devices
get the same tools, so they work as cells of one run. They talk to each
other across devices, and a run keeps going when the orchestrator, or the
machine it runs on, stops.

## Words

- **Run**: one orchestrator session and every job it started, directly or
  through its subagents. Its id is the job spec's `group`.
- **Orchestrator**: the agent that started the run. It is usually Claude
  Code on the main laptop, talking to `mito mcp`.
- **Cell**: a subagent, an agent job that mito runs on some device.

## 1. Every agent can call mito

- `mito mcp install [--agent claude|codex|gemini|opencode|all]` adds the
  `mito` MCP server to each agent's own config:
  - Claude Code: `claude mcp add --scope user mito -- <mito> mcp`
  - Codex: a `[mcp_servers.mito]` table in `~/.codex/config.toml`
  - Gemini CLI: `mcpServers.mito` in `~/.gemini/settings.json`
  - OpenCode: `mcp.mito` (a `local` server) in `~/.config/opencode/opencode.json`
- The command is idempotent and leaves the rest of each file alone.
  `--print` shows what it would change.

## 2. Cells get mito too

When the coordinator starts an agent job, it mints a client token for that
job. The token is revoked when the job ends, and it is listed under its
job, not in `mito tokens`. The worker gives the job:

- `MITO_URL`, `MITO_TOKEN`: the `mito` command and `mito mcp` work as-is.
- `MITO_GROUP`: the run. Jobs the cell starts join the same run, with the
  cell as their parent.
- `MITO_JOB_ID` (already set), `MITO_DEVICE`, and `PATH` with the folder
  holding `mito`, when `mito` sits next to the worker. That covers the
  desktop app and the CLI download; the phone app has no `mito`.

It also wires up MCP for the agents that support it:

- claude: `--mcp-config <json>` and `--allowedTools mcp__mito`
- opencode: `OPENCODE_CONFIG_CONTENT`
- gemini: `GEMINI_CLI_SYSTEM_DEFAULTS_PATH`, a lowest-precedence file that
  merges with the user's own servers
- codex: `-c mcp_servers.mito.*`, best effort

And it gives the agent a **cell brief**: `--append-system-prompt` for
claude, a prefix to the prompt for the others. The brief says:

- you are a cell of run R on device D, started by P;
- your final message is your result and goes back to your parent;
- changes in your workspace come home as a patch, so don't push;
- how to reach peers (`mito_peers`, `mito_send`, `mito_inbox`, or the
  `mito` command);
- deliver to another device only if the task says to.

## 3. Agent to agent (A2A), across devices

The coordinator keeps a mailbox per run. It is stored and copied to the
standby.

- `mito_peers`: the agents in my run: job id, agent, device, state, title,
  and which one is the orchestrator.
- `mito_send {to, text}`: `to` is a job id, `parent`, `orchestrator` or
  `run` (everyone else in the run).
- `mito_inbox {wait_secs?}`: messages to me since I last read, waiting up
  to `wait_secs` for one.
- The same commands for people: `mito send <to> "text"` and
  `mito inbox [--run R]`.
- Messages to a job that has ended stay readable. Whoever adopts the run
  reads the orchestrator's mail.

## 4. Runs, liveness and control from the main device

- `mito mcp` heartbeats its run every 10 s, sending the agent's name (from
  MCP `clientInfo`), the device and the folder. A run's orchestrator is
  **alive** while its heartbeat is under 30 s old, or while its own job is
  active when the orchestrator is itself a mito job.
- `GET /api/runs`, the `mito_runs` tool and the `mito runs` command list
  runs: orchestrator alive or stopped, agent, device, and job counts by
  state.
- `mito_adopt {run}`: this session takes over a run. New jobs join it, it
  reads the orchestrator's mailbox, and it gets each job's state and
  result.
- `mito_restart {job_id, device?}`: run a job again from the start, in the
  same run and with the same parent.
- `restart_on_fail` (0 to 5) on spawn and run: the coordinator re-queues a
  job that fails, up to that many times. This is separate from
  `max_retries`, which covers a lost device.
- Pause, resume and cancel already exist (`mito_pause`, `mito_resume`,
  `mito_cancel`).

## 5. Survive the main machine going down

The coordinator already reloads everything from its SQLite database on
restart: a running job waits `orphan_grace` for its worker to come back.
A standby is a second copy of that database, kept fresh, that becomes
the coordinator when the main one goes away.

- `mito standby <device>` (admin), or the desktop app's toggle, picks the
  standby. It must be a device running the desktop app's daemon. The
  coordinator sends that device a replica token over its worker
  connection.
- The standby's runtime pulls `GET /api/replica` every 5 s, only when
  something changed. The coordinator answers with a `VACUUM INTO` copy of
  its database, with the logs of finished jobs left out.
- Workers and clients learn the fallback addresses (`CoordMsg::Fallbacks`,
  and `fallbacks` in `/api/cluster`, saved in `cli.json` and in a cell's
  `mito.json`). When one address fails, they try the next.
- The standby takes over after 20 s without reaching the main
  coordinator: it opens the replica as a coordinator on its port, and
  running jobs reattach as their workers reconnect.
- Fail back: when the main machine starts again, it asks its fallbacks
  first. If one has taken over, it pulls that copy, starts from it, and
  tells the standby to step down. Workers prefer the main machine again,
  so they come home.

As built:

- The main machine checks its fallbacks every 10 s (it may have slept
  rather than restarted). It takes a standby's copy only when the copy
  is worth taking (`worth_taking`): more devices online, more jobs in
  all, or more finished jobs than its own. Otherwise it tells the
  standby to step down at once.
- Taking the copy (`Db::adopt_copy`) checks it is a SQLite file, keeps
  the main machine's own logs for jobs the copy has none for (the copy
  leaves finished jobs' logs out), and swaps it in for the live file.
- The replica token is an admin token named `standby:<device>` that may
  only call `/api/replica`, replaced on every reconnect and hidden from
  the token list. The fixed admin token is stored in the database too,
  so it works on the standby after a takeover.
- Limits: one standby. In a network split both machines serve; when
  they can talk again, the main machine keeps whichever copy is worth
  more by the rule above, and work recorded only on the other side is
  lost. The last few seconds before the main machine went away may be
  missing from the copy: a job submitted then is unknown to the standby,
  which tells its worker to drop it; a job that started then is still
  queued in the copy, so it starts again from the beginning.

## Order

1. Cells: job tokens, environment, MCP wiring, brief.
2. Runs and mailboxes: API, tools, CLI, liveness, adopt, restart,
   `restart_on_fail`.
3. `mito mcp install`.
4. Standby and failover.
5. Site: agents call mito; A2A and failover.
