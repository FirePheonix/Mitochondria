Mitochondria turns your laptops, desktops and Android phone into one network for coding agents and commands. Each job runs on whichever device has the most room.

## New in this release

- **You can type and paste in the phone's terminal.** The sign-in screen kept its text field locked, and the keyboard covered it. The field now stays above the keyboard, there is a **Paste** button, tapping the terminal opens the keyboard, and Claude Code accepts a pasted code.
- **Agents on other devices can edit files.** An agent may now change files in the workspace made for its job, and the changes come back for review. It still can't touch files outside it or run commands without permission.
- **They ask for the rest.** When Claude Code on another device is refused something, the agent that sent it is told exactly what, can ask you, and carries on the same session with that permission.
- **No more sitting and waiting.** Claude Code gets a job back at once and is woken when it finishes, with the new `mito wait`.
- An agent's answer arrives as its answer again, not as raw output from newer Claude Code versions.

Update the app on the phone and on your computers to get all of these.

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
3. For an Android phone, install `mito-android.apk` (allow installing from your browser when asked), and follow it: it asks for the address and **Mitochondria app** code from **Add a device**, then sets the phone up.

The installers aren't code-signed yet. On Windows, click **More info → Run anyway**. On macOS, right-click the app and choose **Open**, or run `xattr -dr com.apple.quarantine /Applications/Mitochondria.app`.

More detail: [docs/testing-two-devices.md](https://github.com/FirePheonix/Mitochondria/blob/main/docs/testing-two-devices.md).
