Mitochondria turns your laptops, desktops and Android phone into one network for coding agents and commands. Each job runs on whichever device has the most room.

## New in this release

- **The phone app has everything the desktop has.** The cell's characters on each tab (long-press one to see what it is), the first-run tour, How it works with the animated stories, Settings with dark and light, and signing a device in to Claude Code straight from your phone.
- **The memory you give a phone is the memory it uses.** Pick 2 GB and Mitochondria can use all 2 GB whenever the phone has it free, always leaving 768 MB for Android and your apps. Before, a phone kept a third of itself back whatever you chose, so a 2 GB phone was offered a few hundred MB. "No limit" is now called "Automatic", since it keeps that cautious third.
- **It says why.** Under every memory bar, on the desktop and the phone: "can use all 2.0 GB you chose", or "less than the 2.0 GB you chose: the phone has only 1.5 GB free".
- **The Mitochondria icon on Android**, in place of the placeholder.
- **Clearer This phone tab**: coding agents like Claude Code run on your computers, not on the phone; the phone takes commands, and the Linux box gives them Ubuntu's tools.

Update the main laptop too: it decides how much each device gets.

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
