export const REPO = "https://github.com/FirePheonix/agent-distib-compute";
export const RELEASES = `${REPO}/releases/latest`;
export const DL = `${RELEASES}/download`;
export const VERSION = "0.1.4";
/** Your Buy Me a Coffee page: replace with buymeacoffee.com/<your handle>. */
export const COFFEE = "https://buymeacoffee.com/";

export type OsKey = "windows" | "mac" | "linux" | "android";

export const DOWNLOADS: Record<
  OsKey,
  { label: string; file: string; href: string; note: string; cli?: { file: string; href: string } }
> = {
  windows: {
    label: "Windows",
    file: `Weft-${VERSION}-win-x64.exe`,
    href: `${DL}/Weft-${VERSION}-win-x64.exe`,
    note: "Installer · Windows 10 and 11",
    cli: { file: "weft-windows-x86_64.zip", href: `${DL}/weft-windows-x86_64.zip` },
  },
  mac: {
    label: "macOS",
    file: `Weft-${VERSION}-mac-arm64.dmg`,
    href: `${DL}/Weft-${VERSION}-mac-arm64.dmg`,
    note: "Apple Silicon",
    cli: { file: "weft-macos-arm64.tar.gz", href: `${DL}/weft-macos-arm64.tar.gz` },
  },
  linux: {
    label: "Linux",
    file: `Weft-${VERSION}-linux-x86_64.AppImage`,
    href: `${DL}/Weft-${VERSION}-linux-x86_64.AppImage`,
    note: "AppImage and .deb · x86_64",
    cli: { file: "weft-linux-x86_64.tar.gz", href: `${DL}/weft-linux-x86_64.tar.gz` },
  },
  android: {
    label: "Android",
    file: "weft-android.apk",
    href: `${DL}/weft-android.apk`,
    note: "App, or the Termux worker",
    cli: { file: "weft-android-arm64.tar.gz", href: `${DL}/weft-android-arm64.tar.gz` },
  },
};
