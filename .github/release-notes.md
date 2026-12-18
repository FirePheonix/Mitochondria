Mitochondria turns your laptops, desktops and Android phone into one network for coding agents and commands. Each job runs on whichever device has the most room.

## New in this release

- **A new desktop app.** It is built on Electron, and Mitochondria's work now runs in a background service (`mitod`). Closing the window, or quitting the app, keeps your computer sharing. It has a redesigned interface, a quick-open bar (Ctrl K), and the agents' own logos.
- **Terminals.** Open Claude Code, Codex, Gemini CLI, OpenCode or a shell on any of your devices and type into it from the desktop app or your phone. A grid view shows every running agent side by side.
- **Sessions you can continue.** Pick up an agent's session where it stopped, with a summary of what it did.
- **The phone app** has a Terminals tab and a lighter, cleaner look.
- **Sign in with Google** (early). Settings, then Account, signs the app in through your browser. Nothing needs an account yet.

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
