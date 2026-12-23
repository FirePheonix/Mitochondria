Mitochondria turns your laptops, desktops and Android phone into one network for coding agents and commands. Each job runs on whichever device has the most room.

## New in this release

- **Install Claude Code on your phone.** Under **This phone**, a new **Agents** card installs Claude Code, Codex, Gemini CLI or OpenCode inside the phone's Linux box with one tap, and shows the install as it happens. Then sign it in from the same card.
- **Agents on the phone take real work.** Once an agent is installed there, the phone tells your network, and your laptop's Claude Code can hand agents to the phone like any other device. Send it smaller tasks: it's slower than a computer.
- **Terminals and repository jobs on a phone use its Linux box** automatically, so `git`, `npm` and the rest are there.

Update the main laptop too: it decides which device gets each agent.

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

More detail: [docs/testing-two-devices.md](https://github.com/FirePheonix/Mitochondria/blob/main/docs/testing-two-devices.md).
