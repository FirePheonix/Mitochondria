Weft turns your laptops, desktops and Android phone into one network for coding agents and commands. Each job runs on whichever device has the most room.

## Which file do I need?

| Device | Download |
|---|---|
| **Windows**: desktop app | `Weft_*_x64-setup.exe` (or the `.msi`) |
| **macOS** (Apple Silicon): desktop app | `Weft_*_aarch64.dmg` |
| **Linux**: desktop app | `Weft_*_amd64.AppImage` or `Weft_*_amd64.deb` |
| **Android phone**: Weft app (control + share this phone) | `weft-android.apk` |
| Android phone with Termux instead | `weft-android-arm64.tar.gz` |
| Command line: coordinator, worker and `weft` CLI | `weft-windows-x86_64.zip`, `weft-linux-x86_64.tar.gz`, `weft-macos-arm64.tar.gz` |

## Getting started

1. Install the desktop app on the computer that is on the most, and choose **Start a network here**.
2. On every other laptop, install the app and choose **Join a network**. The first computer shows a code under **Add a device**.
3. For an Android phone, install `weft-android.apk` (allow installing from your browser when asked), pair it with a **Weft app** code from **Add a device**, and turn on **Share this phone**.

The installers aren't code-signed yet. On Windows, click **More info → Run anyway**. On macOS, right-click the app and choose **Open**, or run `xattr -dr com.apple.quarantine /Applications/Weft.app`.

More detail: [docs/testing-two-devices.md](https://github.com/FirePheonix/agent-distib-compute/blob/main/docs/testing-two-devices.md).
