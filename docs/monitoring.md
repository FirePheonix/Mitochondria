# Monitoring

The coordinator watches its own cluster and keeps a short history, so you can
see how devices and jobs behave without extra infrastructure. Everything here
is read-only with respect to scheduling: the monitor consumes the coordinator's
event stream and read-only views.

## Device history

Every 10 seconds the coordinator samples each known device: CPU usage, memory
available and total, schedulable memory, battery percent and charging, running
jobs, and whether it is online. It keeps 10-second samples for the last hour and
1-minute averages for the last 24 hours, in memory only (history starts empty
after a restart). At most 256 devices are tracked; the least recently seen one
is dropped first.

    GET /api/devices/{id or name}/history?window=1h     10 s samples
    GET /api/devices/{id or name}/history?window=24h    1 min averages

    mito history laptop --window 1h

`mito history` draws sparklines for CPU, memory use, running jobs, battery and
online state.

## Job statistics

    GET /api/stats?window=24h        (1h, 24h, 7d... up to 30d)
    mito stats --window 24h

Jobs created in the window, counted by state, with the success rate
(succeeded over succeeded, failed, timed out and memory exceeded; cancelled
jobs are left out), p50 and p95 run duration and queue wait (created to
started), broken down per device and per job kind (`shell`, `command`,
`agent:<name>`), and the most common failure reasons. At most the newest
20,000 jobs are examined. Agents can call the `mito_stats` MCP tool.

## Prometheus

    GET /api/metrics       (any API token, as a bearer token)

Text exposition format, labelled by device name and platform:

| Series | Meaning |
| --- | --- |
| `mito_device_online`, `_cpu_usage_percent`, `_memory_available_megabytes`, `_memory_total_megabytes`, `_schedulable_megabytes`, `_battery_percent`, `_charging`, `_running_jobs`, `_draining` | per device gauges |
| `mito_jobs{state}` | jobs currently held, by state |
| `mito_jobs_finished_total{state}` | jobs that finished since the coordinator started |
| `mito_queue_length`, `mito_workers_connected`, `mito_devices_total` | cluster gauges |
| `mito_coordinator_uptime_seconds`, `mito_build_info{version}` | the coordinator itself |

A scrape config:

    - job_name: mito
      metrics_path: /api/metrics
      authorization: { credentials: "<a client token>" }
      static_configs: [{ targets: ["coordinator:7070"] }]

## Alerts

Alerts go to webhooks. Settings are admin-only (webhook URLs often contain
secrets) and are stored in the coordinator's database.

    mito alerts show
    mito alerts add-webhook https://ntfy.sh/my-topic --kind ntfy
    mito alerts remove-webhook https://ntfy.sh/my-topic
    mito alerts set --offline-after-secs 600 --on-job-timeout false --quiet-hours 22-7
    mito alerts test

    GET|PUT /api/settings/alerts

    {
      "webhooks": [{ "url": "https://...", "kind": "json" }],
      "device_offline_after_secs": 300,
      "on_job_failed": true,
      "on_job_timeout": true,
      "on_memory_exceeded": true,
      "requeue_alert_attempts": 3,
      "quiet_hours": { "start_hour": 22, "end_hour": 7, "utc_offset_minutes": 0 }
    }

Kinds: `json` (a Mitochondria event object), `ntfy`, `discord`, `slack`.

What raises an alert:

- a device offline longer than `device_offline_after_secs` (one alert per
  outage, and one when it comes back);
- a job that ends `failed`, `timed_out` or `memory_exceeded`, with the last 1 KB
  of its output;
- a job re-queued after losing its device `requeue_alert_attempts` times (0
  turns this off).

Safeguards: each job event alerts once; at most 30 alerts per hour are sent
and the rest are summarised in one message when there is room again; quiet
hours hold alerts back (they are dropped, not delayed). Webhook URLs must be
http or https, requests time out after 10 seconds, redirects are followed only
to http(s), and one retry is made after a failure. Tokens are never put in a
payload, and logs mention only the webhook's host.
