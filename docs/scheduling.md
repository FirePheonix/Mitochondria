# Scheduled jobs and agents

Status: built (build order steps 1 to 3: core, missed runs and conditions, agent scheduling through the CLI and MCP). The dashboard and phone UI (step 4), schedule events on the event stream and revoke interaction are not built yet. Owner is stored as `<role>:<token fingerprint>` until tokens have ids. Decisions taken: default `if_unavailable` is `wait`; scheduled agent jobs default to a 30 minute timeout; timezone is set on the schedule (default the coordinator host's zone, UTC if undetectable).

## What it is

A **schedule** is a saved job that Mitochondria starts for you later, once or on a repeat:

- "Every night at 2 am, run the test suite on the desktop."
- "Every weekday at 9, have Claude on my laptop summarise yesterday's commits."
- "Tomorrow at 6 pm, run this script on the phone while it charges."
- "In 20 minutes, have an agent check whether the deploy went green."

It builds on what already exists: a schedule holds a normal `JobSpec` (shell, script, or agent with a prompt) plus a timing rule. When the time comes, the coordinator submits that spec as an ordinary job. Placement, limits, pause/resume, logs, retries and the dashboard all work unchanged.

## Principles

1. **The coordinator is the clock.** Devices sleep, lose Wi-Fi and get switched off, so no device runs its own cron. The coordinator stores schedules in SQLite and fires them. If it restarts, it picks up where it left off.
2. **A schedule is a job template, not a new kind of job.** One code path to place and run work.
3. **"On device X" is placement, as for any job.** The target can be a specific device, a platform, tags, or "anywhere with room".
4. **Offline targets are a policy, not an error.** Each schedule says what to do if its device is unavailable at fire time.
5. **Agents can schedule themselves.** The MCP server and CLI expose the same operations, so a running Claude can say "check this again in an hour" or "run this every morning".
6. **Safe by default.** Overlap protection, a cap on schedules per token, and agent runs with a time limit.

## Who can do what

| Role | Schedules |
|---|---|
| Admin | Create, edit, delete, pause any schedule; see all runs |
| Client (phone app, CLI, an agent over MCP) | Create and manage its own schedules; see all schedules, read-only |
| Worker | Nothing; workers never touch the API |

A schedule remembers which token created it. Revoking that device later (roadmap: revoke) pauses its schedules and asks the admin what to do with them, instead of letting them run on without an owner.

## Timing rules

Three forms, one field each:

- `cron`: five-field cron ("0 2 * * *") plus an IANA timezone ("Asia/Kolkata"). Default timezone is the coordinator's.
- `every`: a plain interval ("30m", "6h"). Counts from the previous start, not the previous finish.
- `at`: a single timestamp. The schedule is marked done after it runs.

Input is friendly in the CLI and dashboard ("every weekday at 9am", "in 20 minutes") and stored as one of the three forms above, so the stored value is always unambiguous.

Daylight-saving rules: a time that does not exist (spring forward) fires at the next valid minute; one that happens twice (fall back) fires once.

Optional **jitter** (for example up to 5 minutes) so many schedules at midnight do not all start together.

## Target and conditions

The schedule's `placement` is the existing one: `device`, `platform`, `tags`. On top of that, optional conditions evaluated at fire time using data the coordinator already has:

- `only_when_charging` / `min_battery`
- `only_when_idle` (once idle-based sharing from the roadmap exists)
- `require_device_online` versus "run on any matching device"

## When the target is not available

A per-schedule `if_unavailable` choice:

| Policy | Behaviour |
|---|---|
| `skip` | Record a skipped run and wait for the next time. Right for "every 5 minutes" checks. |
| `wait` (default) | Queue the job with a reason ("waiting for Pixel to come online"), up to `wait_limit` (default 1 hour for repeating, 24 hours for one-shot). After that it is skipped. |
| `catch_up` | Run once when the device returns, however many runs were missed. Right for "nightly backup on the phone". Never runs the whole backlog. |

The same policy covers a coordinator that was down at fire time.

## Overlap

A per-schedule `if_still_running` choice: `skip` (default), `queue` (start when the previous run finishes, at most one waiting) or `allow`. This keeps a slow nightly job from piling up.

## Agents scheduling agents

This is the part that makes Mitochondria more than cron.

- **MCP tools**: `mito_schedule`, `mito_schedules`, `mito_unschedule`, `mito_schedule_pause`/`resume`. An agent on any device can create a schedule for any device it is allowed to reach: "tell the laptop's Claude to review open PRs at 9 tomorrow".
- **Self follow-up**: a one-shot `at` schedule with the same agent, device and repo, and a prompt that says what to continue. Result of the earlier run (job id and summary) is passed in as context.
- **Guard rails**:
  - agent-created schedules are labelled with who made them and from which job;
  - a depth limit, so a scheduled agent cannot endlessly schedule more of itself (default depth 3, and it is shown in the dashboard);
  - a per-token cap (default 20 active schedules) and a minimum interval for agent-created repeats (default 5 minutes);
  - an `expires` date for any repeating schedule an agent creates (default 30 days), after which it asks to be renewed.
- **Phone as controller**: the phone app lists schedules, pauses them from the lock screen and creates new ones. Phone as target works the same as any worker: Termux worker, `catch_up` policy, battery conditions.

"Claude that is currently running on my laptop" is not something Mitochondria can reach into. What it can do is start a *new* agent run on the laptop with a prompt, in a chosen repo, which is what `JobKind::Agent` already is. Interactive terminals and follow-up prompts in the same workspace (roadmap: agent sessions) would later let a schedule *continue* an earlier session rather than start fresh.

## Data model

New SQLite tables in the coordinator:

```
schedules(
  id, name, owner_token_name, created_ms, updated_ms,
  spec            -- JobSpec as JSON (includes placement)
  kind            -- cron | every | at
  expr            -- "0 2 * * *" | "30m" | RFC 3339 timestamp
  timezone, jitter_secs,
  if_unavailable, wait_limit_secs, if_still_running,
  conditions      -- JSON: charging, min_battery, idle
  state           -- active | paused | done | expired
  next_fire_ms, last_fire_ms, expires_ms,
  depth, parent_job_id, run_count
)
schedule_runs(
  schedule_id, fired_ms, job_id, outcome  -- started | skipped(reason) | missed
)
```

`Job` gains an optional `schedule_id` so the dashboard can link a run back to its schedule.

## Coordinator behaviour

- A timer task sleeps until the earliest `next_fire_ms`, fires everything due, and recomputes next fire times. It also wakes when a schedule changes.
- Firing builds a job from the stored spec, applies conditions and the overlap policy, then submits it through the same function as `POST /api/jobs`.
- On startup it looks at `next_fire_ms` values in the past and applies each schedule's `if_unavailable` policy; it does not replay a backlog.
- Schedule changes are broadcast on the event stream (`schedule_created`, `schedule_fired`, `schedule_skipped`...), so the dashboard updates live.

## API, CLI, MCP, dashboard

- **API**: `GET/POST /api/schedules`, `GET/PATCH/DELETE /api/schedules/{id}`, `POST .../pause`, `.../resume`, `.../run-now`, `GET .../runs`.
- **CLI**:
  - `mito schedule add --cron "0 2 * * *" --device desktop -- cargo test`
  - `mito schedule agent --every 6h --device laptop --repo ~/code/app claude "triage new issues"`
  - `mito schedule list | pause | resume | run-now | rm`
- **MCP**: the five tools above.
- **Dashboard**: a Schedules view (next run, last result, target device, owner), a "Schedule this" button on any finished job, and a small calendar-style preview of the next five run times when editing.
- **Phone app**: list, pause/resume, "run now".

## Edge cases to test

- Coordinator restarts across a fire time, with each `if_unavailable` policy.
- Device offline at fire time, comes back before and after `wait_limit`.
- Overlap policies with a job that outlives its interval.
- Daylight-saving transitions and a non-default timezone.
- Pause/resume of a schedule while a run is in flight (the run is a normal job, so its own pause/resume is separate).
- Agent depth limit, per-token cap and minimum interval.
- Revoked or deleted owner token.
- Clock jumps backwards or forwards on the coordinator host.
- A schedule whose target device is forgotten.

## Build order

1. **Core**: tables, cron/every/at parsing and next-fire computation (unit tests first), the timer task, firing through the normal submit path, `skip` and `wait` policies, overlap policies. API and CLI.
2. **Missed runs and conditions**: `catch_up`, restart handling, battery/charging conditions, jitter, run history.
3. **Agent scheduling**: MCP tools, depth and rate limits, expiry, owner labels, revoke interaction.
4. **Surfaces**: dashboard Schedules view and "Schedule this", phone app list and controls.
5. **Later**: idle-based conditions (with idle sharing), notifications when a scheduled agent fails or needs input (with agent sessions), continuing a previous session instead of starting fresh.

## Open questions for you

1. **Default when the target device is off**: `wait` (what I picked) or `skip`?
2. **How much freedom should agents have?** My defaults (20 schedules, 5-minute minimum, 30-day expiry, depth 3) are cautious. Looser, or require an admin to approve agent-made repeating schedules?
3. **Cost control**: should scheduled agent runs have a default timeout (say 30 minutes) so a runaway prompt cannot burn tokens overnight?
4. **Timezone**: coordinator's, or the creating device's?
