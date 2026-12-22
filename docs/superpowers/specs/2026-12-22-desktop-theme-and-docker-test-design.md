# Desktop theme refresh and a Docker test network

Date: 2026-12-22. Status: approved in chat ("UI ka soch theek hai"; the test method was left to the builder).

## Intent

The desktop app works but doesn't look like a coding tool. Watermelon (the user's other app) does: a calm, warm-black shell, the main content on a floating card, a dithered pixel scene behind it, mono type for anything code-like, colour only where it means something. Take that whole feel, not its screens, and make it Mitochondria's own. Dark and light are both first-class. Mobile follows after desktop.

Separately, prove the product's core promise on real processes: work from this laptop lands on other "devices", streams back, and the RAM numbers the UI shows are true. Docker Desktop stands in for the other devices.

## Goals

- Desktop UI: floating stage card, own dithered backdrop, mono details, pixel memory meters, a right-hand live panel on session/job pages. Dark and light equally polished.
- A repeatable Docker test network and a written report of what works and what breaks.

## Non-goals

- Copying Watermelon's screens, pixel agents or hill scene.
- Changing the protocol, scheduler or daemon in this pass (bugs found by the test get reported, and fixed only when small and clearly ours).
- Mobile in this pass beyond sharing the tokens (separate step after desktop).

## Anti-goals

- A theme that looks good in the mock and breaks with real data (long names, offline devices, 0 jobs).
- Putting the user's Claude credentials into a container. Not needed for this test.

## Approaches considered (UI)

1. **Re-skin tokens only** (colours, fonts): cheapest, but the current flat full-bleed layout is what makes it read as a dashboard. Rejected.
2. **Port Watermelon's components**: fastest to "look the same", but it's a copy and the information is different (devices/jobs, not PRs). Rejected.
3. **Keep our pages and data, change the composition and the surfaces** (stage card, backdrop, meters, mono): chosen.

## UI design

- **Shell**: sidebar flat on the panel tone; main content in a stage card (12px radius, 1px line, inset top highlight, soft drop shadow), 8px off the window edges.
- **Backdrop: "cristae"**. A canvas, Bayer-dithered like Watermelon's, but the shapes are folded membranes (stacked sine-like ribbons that bend into each other, the inner folds of a mitochondrion), with sparse twinkling cells. It drifts slowly. Its density follows the network's memory pressure (used/total across online devices), so a busy network looks busier. Full strength on Home, faint on dense pages. Respects reduced motion.
- **Palette**: warm graphite (dark #1b1b1a family) and warm paper (light #fafaf8 family). Ink for primary actions. One warm accent (ember) only for "live/running". State colours (green/amber/red) unchanged in meaning.
- **Type**: Bricolage Grotesque for UI; a mono (Geist Mono, falling back to JetBrains Mono/Cascadia/Consolas) for commands, job ids, MB/GB and badges.
- **Pixel meters**: memory bars drawn as small square cells (used / reserved / free), the same in the sidebar device list, device pages and the right panel.
- **Right panel**: on a session or job, a live terminal plus the device's memory meter and sparkline.

## Docker test method

Topology, all on this laptop:

```
 Windows host
   mito-coordinator (native, :7070)      <- the "main machine"
   mito-worker      (native)             <- the laptop as a device
   mito CLI / desktop app                <- where work is sent from
 Docker Desktop (2 GB VM, 12 CPUs)
   mito-dev-a   worker, --memory 1g      <- "small linux box"
   mito-dev-b   worker, --memory 640m    <- "tiny linux box"
   both join with --coordinator host.docker.internal:7070 --pair <code>
```

Linux binaries are built inside a `rust` container (no cross toolchain on Windows). Each worker container gets a stand-in `claude` on PATH: a script that behaves like `claude -p` (streams lines, allocates a chosen amount of real memory, edits a file in the workspace, exits 0), so agent detection, placement, streaming and the change patch are exercised without any credentials.

Scenarios, each with a pass/fail line in the report:

1. Containers register as devices; what memory do they report: the container limit or the VM's 2 GB? (The scheduler is only right if it is the limit.)
2. Placement spreads work: submit several shell jobs, check worst-fit lands them across devices.
3. RAM moves: a `stress` job on a container; telemetry and the UI show it; a job over its own limit ends `memory_exceeded`.
4. Agent sharing: `mito agent claude ... --repo <local test repo>` lands only on devices that have `claude`, streams, and returns a patch (`mito diff`).
5. Terminal path: open a terminal on a container device from the laptop and run commands (laptop -> coordinator -> worker -> PTY in the container).
6. Device loss: `docker kill` a worker mid-job; the job re-queues elsewhere after the grace period.
7. Container OOM: a job that pushes the container past its Docker limit; what the worker and coordinator say.
8. The desktop app (Electron, real daemon, not the mock) shows the containers and their live memory.

## Left to the builder

Exact backdrop maths, accent value, test repo contents, container names, how the report is laid out.
