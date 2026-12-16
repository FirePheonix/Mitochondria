# Audit follow-ups (December 2026)

Every finding from the December code audit is now fixed. This records where
each one landed, for anyone tracing a behaviour back to the audit.

## CLI and MCP

- `weft logs` and `weft logs -f` read every page of output, fill gaps left by
  `lagged` events from the stored log, and reopen a dropped event stream with
  backoff (`client.rs`: `logs_from`, `follow`).
- Ctrl-C in `weft run` and `weft agent` cancels the remote job.
- MCP: each request runs in its own task; `notifications/cancelled` aborts the
  request, and cancels a job it submitted but never reported; waits are capped
  at an hour; invalid UTF-8 is read lossily; batches and non-objects get
  -32600.
- Addresses: `https://host` keeps port 443, the scheme is case-insensitive,
  bare IPv6 is bracketed (`normalize_url`).
- `weft pair` with a worker code refuses instead of overwriting the saved
  login.
- Ids, names and query values are percent-encoded (`enc`).

## Scheduler

- `cpu`, `mem_mb` and `disk_mb` are validated and sums saturate.
- When the only eligible device is the one being avoided, the reason names it
  instead of saying "0 MB usable".
- Candidates are sorted by device id, so ties are deterministic, and active
  jobs are indexed by device in one pass.

## Worker

- `StartJob` with an invalid job id is answered with `JobRejected`; cancel,
  drop, pause and resume only act on jobs the worker accepted.
- A Docker job's path workspace may not contain `:` beyond a drive letter, so
  it cannot add mount options to `-v`.
- The `#[cfg(unix)]` Linux box unpacker tests run on the Ubuntu CI runner.
