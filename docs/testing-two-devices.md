# Trying Mitochondria on a second laptop and an Android phone

Prebuilt binaries are attached to each GitHub release (built by `.github/workflows/release.yml`):

| File | For |
|---|---|
| `mito-windows-x86_64.zip` | Windows laptop: coordinator, worker, `mito` CLI |
| `mito-linux-x86_64.tar.gz` | Linux laptop (Arch etc.) |
| `mito-macos-arm64.tar.gz` | Apple Silicon Mac |
| `mito-android-arm64.tar.gz` | Phone, inside Termux: worker and `mito` CLI |

To cut one, push a tag: `git tag v0.2.0 && git push origin v0.2.0` (a `-suffix` makes it a prerelease), or run the **release** workflow by hand from the Actions tab. Files from the newest full release are always at `https://github.com/FirePheonix/agent-distib-compute/releases/latest/download/<file>`.

## 1. Main machine (coordinator + worker)

```sh
./mito-coordinator          # prints a dashboard URL and a worker pairing code
./mito-coordinator --print-admin-token   # the admin token, when you need it
./mito-worker --pair <code>
```

Open the dashboard URL. If a firewall is on, allow TCP 7070 and UDP 47070. Find this machine's LAN address (`ipconfig` / `ip a`).

## 2. Second laptop

Unpack the right archive, then:

```sh
./mito-worker --coordinator <main-machine-ip>:7070 --pair <code>
```

Same Wi-Fi: you can leave out `--coordinator`; the worker finds the coordinator itself. Get a fresh code from the dashboard's **Add a device** button. Check the laptop shows up under Devices.

## 3. Android phone (Termux)

Install Termux from F-Droid, not the Play Store build (Termux:API and Termux:Boot are optional). Then in Termux:

```sh
pkg install -y curl && curl -fsSL https://github.com/FirePheonix/agent-distib-compute/releases/latest/download/mito-android-arm64.tar.gz | tar xz
cd mito-android-arm64
bash packaging/termux/install.sh --binary ./mito-worker --coordinator <main-machine-ip>:7070 --pair <code>
```

The desktop app's **Add a device → Android phone** shows this command with the address and code filled in.

Then in Settings, Apps, Termux, Battery, choose Unrestricted. The phone has to reach the main machine, so same Wi-Fi or a Tailscale address.

If the binary will not run, build on the phone instead: leave out `--binary` and the installer compiles from a checkout of the repo.

## 4. What to check

- `mito login --url http://<main-machine-ip>:7070 --token <admin token>`, then `mito status` lists all three devices.
- `mito run --platform android -- uname -a` runs on the phone.
- Spread work: `mito run --detach --mem 1500 -- mito-worker stress --mb 1200 --secs 120`, eight times; the jobs split by free memory.
- Pause one from the dashboard, or `mito pause <id>`, and CPU drops on that device; `mito resume <id>` continues it.
- Token roles: in the dashboard, **Add a device**, then **Get a controller code**; pair the phone app or `mito pair --url ... <code>` with it. That token can run jobs but `mito drain`, `mito pair-code` and forgetting a device are refused (403). A worker token cannot call the API at all.
- Failure: turn the laptop's Wi-Fi off for 10 s, then for over 30 s; its jobs go `orphaned` and re-run elsewhere.

More scenarios are in [validation.md](validation.md).
