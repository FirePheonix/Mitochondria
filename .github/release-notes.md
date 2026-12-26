Mitochondria turns your laptops, desktops and Android phone into one network for coding agents and commands. Each job runs on whichever device has the most room.

## New in this release

- **The memory you pick on the phone takes effect.** Changing **Memory for Mitochondria** while the phone was sharing did nothing until the worker restarted. It now applies within seconds, and running jobs carry on. The battery settings too.
- **Phones offer the memory they really have.** Automatic kept back a third of the phone, so a phone with 2.7 GB free offered 270 MB and installing Claude Code waited for 512 MB forever. It now keeps an eighth, and at least 768 MB.

Update the app on your phone to get both. Your computers can stay on 0.1.9.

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
