# Trying Weft on a second laptop and an Android phone

Prebuilt binaries are attached to each GitHub release (built by `.github/workflows/release.yml`):

| File | For |
|---|---|
| `weft-windows-x86_64.zip` | Windows laptop: coordinator, worker, `weft` CLI |
| `weft-linux-x86_64.tar.gz` | Linux laptop (Arch etc.) |
| `weft-macos-arm64.tar.gz` | Apple Silicon Mac |
| `weft-android-arm64.tar.gz` | Phone, inside Termux: worker and `weft` CLI |

To cut one: `git tag v0.1.0-test && git push --tags`, or run the **release** workflow by hand from the Actions tab. The repository is private, so download with `gh release download v0.1.0-test --repo FirePheonix/agent-distib-compute` (after `gh auth login`), or from the Releases page in a browser while logged in.

## 1. Main machine (coordinator + worker)

```sh
./weft-coordinator          # prints a dashboard URL, an admin token and a worker pairing code
./weft-worker --pair <code>
```

Open the dashboard URL. If a firewall is on, allow TCP 7070 and UDP 47070. Find this machine's LAN address (`ipconfig` / `ip a`).

## 2. Second laptop

Unpack the right archive, then:

```sh
./weft-worker --coordinator <main-machine-ip>:7070 --pair <code>
```

Same Wi-Fi: you can leave out `--coordinator`; the worker finds the coordinator itself. Get a fresh code from the dashboard's **Add a device** button. Check the laptop shows up under Devices.

## 3. Android phone (Termux)

Install Termux, Termux:API and Termux:Boot from F-Droid (not the Play Store build). Get `weft-android-arm64.tar.gz` onto the phone (download it there, or `adb push`, or `scp` from a laptop), then in Termux:

```sh
tar xzf weft-android-arm64.tar.gz && cd weft-android-arm64
bash packaging/termux/install.sh --binary ./weft-worker \
     --coordinator <main-machine-ip>:7070 --pair <code>
```

Then in Settings, Apps, Termux, Battery, choose Unrestricted. The phone has to reach the main machine, so same Wi-Fi or a Tailscale address.

If the binary will not run, build on the phone instead: leave out `--binary` and the installer compiles from a checkout of the repo.

## 4. What to check

- `weft login --url http://<main-machine-ip>:7070 --token <admin token>`, then `weft status` lists all three devices.
- `weft run --platform android -- uname -a` runs on the phone.
- Spread work: `weft run --detach --mem 1500 -- weft-worker stress --mb 1200 --secs 120`, eight times; the jobs split by free memory.
- Pause one from the dashboard, or `weft pause <id>`, and CPU drops on that device; `weft resume <id>` continues it.
- Token roles: in the dashboard, **Add a device**, then **Get a controller code**; pair the phone app or `weft pair --url ... <code>` with it. That token can run jobs but `weft drain`, `weft pair-code` and forgetting a device are refused (403). A worker token cannot call the API at all.
- Failure: turn the laptop's Wi-Fi off for 10 s, then for over 30 s; its jobs go `orphaned` and re-run elsewhere.

More scenarios are in [validation.md](validation.md).
