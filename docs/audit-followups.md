# Audit follow-ups (December 2026)

These findings from the code audit wait on branches that are still in
flight. Each is assigned to the next pass over its files.

## CLI and MCP (after the scheduler and monitoring branches merge)

- `weft logs`, `--follow` and `drain_tail` read only the first page of 1,000
  chunks, so long output is cut silently. Page until empty, and on a `lagged`
  event fetch again from the last seq.
- `weft run` has no Ctrl-C handler, so the remote job keeps running. Cancel
  it, or print the id and how to cancel. When the stream drops, reconnect with
  backoff instead of exiting 2.
- MCP: `Instant::now() + Duration::from_secs(wait_secs)` panics for huge
  values. Clamp the wait to 1 h and use `checked_add`.
- MCP requests run one at a time, so a 120 s `weft_run` blocks `ping` and
  `weft_cancel`. `notifications/cancelled` is ignored, one invalid UTF-8 byte
  stops the server, and a batch or non-object request gets no reply. Fix: a
  task per request, lossy reads, and -32600 for invalid requests.
- Address handling: `https://host` gets `:7070` appended, `HTTP://` is
  prefixed twice, and IPv6 isn't bracketed. Parse with a URL parser instead.
- `weft pair` with a worker code overwrites the saved client profile. Don't
  save a token that can't use the API.
- Ids, names and the `state` filter go into URLs without encoding. Encode
  path segments and query values.

## Scheduler maths and validation (with the managing work)

- `validate` doesn't check `cpu`. A negative `cpu` always fits, and it lowers
  the device's committed CPU for every later job. Require a finite value in
  (0, cores], and bound `mem_mb` and `disk_mb`.
- An unbounded `disk_mb` makes the sum overflow, which panics in debug builds
  while holding the coordinator mutex. Use saturating sums and a bound.
- When the only eligible device is the one being avoided, the reason says
  "largest device has 0 MB usable". Compute capacity before the avoid check.
- Candidates come out in HashMap order, so ties are placed non-deterministically.
  Sort by device id. `active_on` is O(devices x jobs) per placement: index
  jobs by device.

## Worker lib.rs (after the worker-connection branch merges)

- When a message arrives, reject invalid job ids (`exec::valid_job_id`):
  answer `StartJob` with `JobRejected`, and ignore `CancelJob`, `DropJob`,
  pause and resume for ids that aren't valid.
- A Docker job with a Path workspace containing `:` can add mount options to
  `-v {ws}:/workspace`. Reject `:` in that path, either in `refuse()` or in
  `docker_args`.
- Run the `#[cfg(unix)]` symlink tests for the Linux box unpacker on Linux
  (CI). They have only been reviewed by hand.
