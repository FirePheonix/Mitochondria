# Signing agents in on other devices, and a clearer desktop app

Date: 2026-12-22. Approved in conversation ("yep, fix everything you've just planned").

## Why

1. A coding agent such as Claude Code only works on a device where it is signed in. Today Mitochondria knows that `claude` is installed, not that it is signed in, so a job can land on a device where it will only fail with a login error. Signing a device in must be easy and must look and feel safe: people should know their login is not copied anywhere.
2. The desktop app reads like a whiteboard. It should look professional, carry the Mitochondria identity (the logo and the site's pixel cast), lean on dithered dot gradients, put dark mode first, and use icons instead of labels, with a first-run explanation of what each part is.

## Decisions (the user's)

- **Sign in on the device itself (option 1), nothing else.** No token handoff and no shared API key. The login is created on the device and never leaves it.
- A short animation in the landing page's isometric style shows how sign-in works and why it is safe, behind **See more**.
- Icons instead of text labels in the navigation; a first-run tour explains each part; the user discovers the rest by clicking.
- Use the Mitochondria logo and the site's pixel characters; pixelated, but not heavily.
- Dotted gradients and dithering; professional; dark mode first ("don't make it too much").

## Design

### Sign-in state (worker → coordinator → scheduler → app)

- `Resources.signed_out: Vec<String>`: agent kinds installed on the device whose login is missing. Sent with every telemetry tick, so it changes as soon as someone signs in. Older workers send nothing, which means "unknown", which never blocks.
- The worker decides only from presence, never content it sends: for `claude`, signed in if `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `CLAUDE_CODE_OAUTH_TOKEN`, `CLAUDE_CODE_USE_BEDROCK` or `CLAUDE_CODE_USE_VERTEX` is set, or `<config>/.credentials.json` exists (`<config>` = `$CLAUDE_CONFIG_DIR` or `~/.claude`), or `~/.claude.json` mentions `"oauthAccount"`, or `<config>/settings.json` mentions `"apiKeyHelper"`. Only a list of kinds leaves the device. Other agents: not reported (unknown).
- The scheduler skips a device whose required agent is in `signed_out`, with the reason "claude isn't signed in on this device; sign it in from Devices". Naming the device does not override this: the job would fail.

### Private terminals

- `JobSpec.private: bool`. A private job's output is never written to the coordinator's database. It is kept in memory while the job runs, so the terminal can read it, and dropped when the job ends. Its output events go only to watchers of that job, not to the network-wide event stream.
- The sign-in terminal is a private PTY job running the agent on the chosen device. The login link Claude prints and the code the user pastes pass through memory only; the credential Claude writes stays in the device's own files.

### Sign-in flow in the app

- A device whose agent is signed out shows "Claude · Sign in" on its row and in its panel.
- **Sign in** opens a dialog: what happens in three short steps, and the safety line "Your login is created on this device and stays there. This terminal isn't recorded." Two actions: **See more** and **Open sign-in terminal**.
- **See more** plays a looping isometric scene (built with the landing page's iso kit) with captions in step: a private terminal opens from your laptop to the device; Claude shows a sign-in link and you open it in your laptop's browser; you paste the one-time code back; the login is saved inside the device, and a dashed outline shows nothing is kept on the laptop or the coordinator.
- **Open sign-in terminal** starts the private terminal inside the dialog. When the device stops reporting the agent as signed out, the dialog shows "Signed in" and offers **Done**.

### The app

- **Rail navigation**: a 56 px icon rail replaces the 248 px sidebar. The logo sits on top and opens the network menu; then New session (+), the pages as icons with live badges, and at the bottom help (replays the tour), theme and settings. Labels appear as tooltips. The fleet list and "working now" move off the rail (Home and Devices already show them).
- **Identity**: the logo (the site's vector mark) in the rail and onboarding; the site's pixel cast (cell, ATP, membrane, cytoplasm, nucleus, ribosome) where its idea lives: the tour, empty states, the device panel (cell), memory (ATP), the coordinator (nucleus).
- **First-run tour**: five steps anchored to the rail (Home, Sessions, Devices, Jobs, Settings), each with its pixel character and one or two lines. Skippable, remembered in `mito.tour`, replayable from help.
- **Dither and dots**: a dithered dot gradient on the rail and behind the stage; stat tiles with a dotted gradient in their meaning's colour; the cristae backdrop stays.
- **Dark first**: the default theme is dark; light remains.

### Test network

- `fake-claude` (the stand-in in the Docker test image) gains a sign-in mode: run without `-p` it prints a sign-in link, reads a pasted code, and writes `~/.claude/.credentials.json`. `up.ps1` keeps `/home/dev/.claude` on a named volume per container, so a sign-in survives a rebuild.

## Not doing

- Copying a login between devices, storing tokens on the coordinator, or detecting sign-in for agents other than Claude.
- Changing the mobile app (it keeps its theme tokens from the previous branch work).

## Left to the builder

Icon choices, exact copy beyond the safety line, the tour's positioning, scene geometry and timing.
