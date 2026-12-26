# The Linux box (phone)

A phone is a poor build machine, but it is a fine place to run `npm`, `python`,
`git`, `vite` and most things an agent reaches for, if it has a real Linux
userland. The **Linux box** gives the Mitochondria app one: an Ubuntu filesystem that
jobs run inside, with no root and no Termux.

Status: experimental. Android only.

## How it works

```
Mitochondria app (Android)
 ├─ libmitoworker.so      the worker, a native executable (already shipped)
 ├─ libproot.so           proot: runs programs "inside" a directory
 ├─ libproot-loader.so    proot's loader (so it never execs from app data)
 ├─ libtalloc.so, libandroid-shmem.so   proot's two libraries
 └─ files/box/rootfs/     Ubuntu Base 24.04 (arm64), downloaded on demand
```

- **proot** intercepts system calls with `ptrace` and rewrites file paths, so a
  program sees `rootfs/` as `/`. It also fakes `root`. No kernel support needed.
- A job with `"backend": "linuxbox"` runs as
  `proot -0 -r rootfs -b workspace:/workspace -w /workspace /bin/sh -c <script>`.
- The device advertises the `linuxbox` backend only when the filesystem is
  installed, so jobs that ask for it are placed only on phones that have one.
- `apt`, `npm`, `pip` and `git` work inside. Nothing is preinstalled but the
  Ubuntu base: a job (or an agent) installs what it needs, and it stays.

## Agents in the box

A phone runs coding agents (Claude Code, Codex, Gemini CLI, OpenCode) inside
the box, like any computer in the network.

- **Install**: chosen while setting the phone up (Settings → Set up this
  phone brings that back), or This phone → Agents → Install. The app sends the phone a
  `linuxbox` job (`mobile/src/agents.ts`): `curl`, `git` and `libatomic1` from
  apt, Node from nodejs.org (pinned version, sha256 checked) into `/usr/local`,
  then the agent from npm. If the box isn't there yet, it is installed first.
- **Found**: the worker looks in the box's `/usr/local/bin`, `/root/.local/bin`
  and `/usr/bin` every few seconds. A new agent is announced with its path
  inside the box (a reconnect, which running jobs survive).
- **Signed in**: Claude counts as signed in when the box has
  `/root/.claude/.credentials.json`. The Sign in button opens a private
  terminal, which on a phone with the box starts inside it.
- **Jobs**: on a phone with the box, an agent installed only there, any
  terminal, and a job with a repository (cloned with the box's git) run inside
  it. Plain commands still run on Android itself. The scheduler places agent and
  repository jobs on phones that have the box, by the same worst-fit as any
  device.
- Not yet: an agent in the box isn't wired to `mito` (it can't spawn agents
  of its own or message its peers), and `mito_diff` has no record of what it
  changed (the baseline is taken with the phone's git, which it doesn't have).

Tried in the same Ubuntu Base 24.04 with chroot on x86-64: the installer, the
scan finding `/usr/local/bin/claude`, and an agent job starting in `/workspace`.

## Why not something else

| Option | Why not |
|---|---|
| Termux | A second app to install and keep alive, and its binaries only run for apps that target an old Android version. |
| Android's own Linux terminal (AVF) | Only some Pixels, and needs a VM. |
| A VM (QEMU) | Slow without KVM, which apps don't get. |
| Docker | Needs root. |

## Constraints

- Android blocks running files written to app storage for apps that target
  Android 10 or newer. proot works around that by loading programs itself, but
  only when the app **targets API 28**, which is what Termux does. The APK is
  sideloaded, so this costs nothing but Play Store eligibility.
- proot is slower than native (every file access goes through the tracer):
  expect installs and builds 2–5× slower than the same phone's native speed.
- No Docker, no systemd, no services that need real root.

## Pieces

1. `BackendKind::LinuxBox` in the protocol; the scheduler only places such jobs
   on devices that list it.
2. `mito-worker`: the proot command line, `box install` (verify and unpack the
   downloaded archive), `box status`, `box remove`, and the backend itself.
3. The Android module: download with progress, start the worker with the box
   flags, report size and state.
4. The **This phone** tab: install, progress, size, remove.
5. CI: fetch proot and its libraries into the APK, target API 28.

## Deleting

The filesystem is the biggest thing Mitochondria puts on a phone (about 100 MB, more
once toolchains are installed). It is removed only when the owner says so, from
the **This phone** tab, which shows its size. Job workspaces inside it follow
the normal rule: removed 24 hours after the job ends, or oldest first when the
disk limit is reached. Nothing else under the box is touched.
