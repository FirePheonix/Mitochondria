# Managing a fleet

Status: plan. Builds on token revocation and device binding (see security.md),
and lands after them because it changes the coordinator's core job state.

Mitochondria starts as "my laptop and my phone". It should stay calm at twenty devices,
thousands of jobs and months of uptime. This covers what an owner needs to keep
it that way, and what the coordinator must do by itself.

## Problems found in the current code

| Problem | Effect | Fix |
|---|---|---|
| Finished jobs are never removed. `Db::delete_finished_before` exists but nothing calls it, and every job ever run stays in memory. | Memory and DB grow forever. Each scheduler pass walks every job, so placement gets slower over time. | Retention (below). Keep only active jobs plus a bounded recent window in memory; read older ones from SQLite on demand. |
| A queued job waits forever. | A job aimed at a forgotten or retired device sits in the queue for good. | `limits.queue_timeout_secs` (default 24 h; 1 h for jobs placed by a schedule). Expiry is a new terminal state, `Expired`, with the reason it was waiting. |
| An assigned job that the worker never confirms stays `Assigned`. | A lost `StartJob` (worker crash between receive and spawn) strands the job until the device disconnects. | If there's no `JobStarted` within 60 s, re-queue the job and tell the worker to drop it. |
| Agent jobs have no default time limit. | A stuck agent runs, and spends money, indefinitely. | Default 2 h for agent jobs, overridable; scheduled agents 30 min (see scheduling.md). |
| Strict first-come placement, with no priority. | A long batch of background jobs delays an interactive one. | `priority` (high, normal, low). Placement walks high to low, and FIFO within a priority. Low-priority jobs are paused first when a device needs memory back. |

## Retention

- Coordinator settings: `jobs_keep_days` (default 14) and `jobs_keep_max` (default 10 000). Logs are kept for as long as their job.
- An hourly sweep deletes finished jobs past either limit, oldest first, through `delete_finished_before` and a new count-based variant. It never touches active jobs or jobs pinned by a user (`pinned: true`, set from the UI with "Keep").
- After the sweep, `VACUUM` runs at most once a day, and only when more than 20% of the DB was freed.
- Memory: active jobs plus the most recent 500 finished jobs. `GET /api/jobs` pages through SQLite for anything older.

## Devices

Admin operations, from the API and then the desktop UI:

- **Rename**: the display name is stored by the coordinator and overrides the name the worker reports.
- **Labels**: owner-set tags, merged with the tags the worker reports. Placement uses both.
- **Maintenance mode**: the existing drain, plus "and pause running low-priority jobs". Shown everywhere as "In maintenance".
- **Retire**: forget the device, revoke its token, and expire jobs waiting for it, as one action.
- **Notes**: a free-text field ("Mum's old laptop, only at night").

## Jobs

- **Re-run**: submit the same spec again, optionally on another device.
- **Bulk actions**: cancel, pause or resume by filter (state, device, label).
- **Dependencies (later)**: `after: [job ids]`, so a test run starts when its build succeeds. The job waits in `Queued` with reason "waiting for job X". A failed dependency fails it.

## Audit log

Append-only `audit` table: time, token id, role, action, target, result.
It records pairing, token minted or revoked, device forgotten, renamed or
drained, job submitted or cancelled, schedule changes, and alert settings
changes. Read it with `GET /api/audit` (admin). It's kept for 90 days.

## Build order

1. Retention and bounded memory, queue timeout, assignment timeout, default agent timeout. All of it is invisible and pure robustness.
2. Priorities, and pausing low-priority jobs under memory pressure.
3. Device rename, labels, maintenance, retire, notes (API and CLI).
4. Audit log.
5. Desktop and phone screens for all of the above, alongside the Schedules and Monitoring views.
6. Job dependencies.
