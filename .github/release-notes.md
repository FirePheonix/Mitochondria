Mitochondria turns your laptops, desktops and Android phone into one network for coding agents and commands. Each job runs on whichever device has the most room.

## New in this release

- **Signing in to Claude Code and other agents works properly.** The sign-in link now opens whole, on desktop and phone; before, it could be cut short and the page refused it. Claude Code, Codex and the others each use their sign-in made for devices without a browser. Codex's one-time code is shown big, and there's a box for the code the page gives you. On desktop, **Copy link** opens the page in another browser.
- **Prompt for your agents.** One click on Home or Devices, or on the phone's home, copies a prompt that gets any coding agent working across your devices: it sets up the mito tools, names what's online and what each device is good for, and brings changes back for you to review.
- **Copy and paste in terminals.** Ctrl+C copies a selection, Ctrl+V pastes, and right-click does either. What a program copies lands on your clipboard.
- **Terminals on the phone fit the screen**, so Claude Code's screen no longer wraps apart. Zoom shows it full size.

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
