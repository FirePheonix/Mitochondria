Mitochondria turns your laptops, desktops and Android phone into one network for coding agents and commands. Each job runs on whichever device has the most room.

## New in this release

- **No accounts, anywhere.** The desktop app's optional Google sign-in is gone and the website is fully static. Devices pair with a 6-digit code, straight over your own network.
- **Let your agents use Mitochondria.** One click on the main laptop (Home, or Settings → This device) adds Mitochondria's MCP server to Claude Code, Codex, Gemini CLI and OpenCode. Restart the agent and ask it, for example, "Use mito to run the test suite on whichever of my devices has the most free memory".
- **Sign a device in to Claude Code from the device itself.** Devices that aren't signed in say so, jobs skip them, and a **Sign in** chip opens a private terminal there. Nothing it shows is stored.
- **The cell, explained.** Your main laptop is the nucleus, your network the membrane, each device a cell, spare memory and CPU the ATP. A first-run tour, hover cards on the sidebar and Help → How it works walk through it with short animations.
- **A new look**: darker, quieter, with the black-on-white Mitochondria icon.
- **Phone app**: the Android build is current again (a library it bundles moved upstream).

Licensed under Apache-2.0.

## Which file do I need?

| Device | Download |
|---|---|
| **Windows**: desktop app | `Mitochondria-*-win-x64.exe` |
| **macOS** (Apple Silicon): desktop app | `Mitochondria-*-mac-arm64.dmg` |
| **Linux**: desktop app | `Mitochondria-*-linux-x86_64.AppImage` or `Mitochondria-*-linux-amd64.deb` |
| **Android phone**: Mitochondria app (control + share this phone) | `mito-android.apk` |
| Android phone with Termux instead | `mito-android-arm64.tar.gz` |
| Command line: coordinator, worker and `mito` CLI | `mito-windows-x86_64.zip`, `mito-linux-x86_64.tar.gz`, `mito-macos-arm64.tar.gz` |

## Getting started

1. Install the desktop app on the computer that is on the most, and choose **Start a network here**.
2. On every other laptop, install the app and choose **Join a network**. The first computer shows a code under **Add a device**.
3. For an Android phone, install `mito-android.apk` (allow installing from your browser when asked), pair it with a **Mitochondria app** code from **Add a device**, and turn on **Share this phone**.

The installers aren't code-signed yet. On Windows, click **More info → Run anyway**. On macOS, right-click the app and choose **Open**, or run `xattr -dr com.apple.quarantine /Applications/Mitochondria.app`.

More detail: [docs/testing-two-devices.md](https://github.com/FirePheonix/agent-distib-compute/blob/main/docs/testing-two-devices.md).
