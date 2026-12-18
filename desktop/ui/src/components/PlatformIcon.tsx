import apple from "@lobehub/icons-static-svg/icons/apple.svg?raw";
import { Monitor, Server, Smartphone } from "lucide-react";

// Platform marks for devices, in their own colours. Windows and Android are
// simple geometric marks drawn here; Apple's comes from @lobehub/icons (MIT)
// and stays in the text colour, as Apple's own mark does.
const appleSvg = apple.replace(/<title>.*?<\/title>/, "").replace(/ height="1em"| width="1em"| style="[^"]*"/g, "");

function Windows({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-label="Windows" role="img">
      <path fill="#0a7cd6" d="M2 4.6 10 3.5v7.8H2zM11 3.36 22 1.8v9.5H11zM2 12.3h8v7.9L2 19.1zM11 12.3h11v9.6l-11-1.5z" />
    </svg>
  );
}

function Android({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-label="Android" role="img">
      <g fill="#34c77b">
        <path d="M3 17a9 9 0 0 1 18 0z" />
        <path d="M6.2 8.2 4.6 5.6a.6.6 0 0 1 1-.6l1.7 2.7zM17.8 8.2l1.6-2.6a.6.6 0 0 0-1-.6l-1.7 2.7z" />
      </g>
      <circle cx="8.3" cy="13.2" r="1.05" fill="var(--canvas)" />
      <circle cx="15.7" cy="13.2" r="1.05" fill="var(--canvas)" />
    </svg>
  );
}

export function PlatformIcon({ platform, size = 14 }: { platform: string; size?: number }) {
  switch (platform) {
    case "windows": return <Windows size={size} />;
    case "android": return <Android size={size} />;
    case "macos":
    case "ios":
      return <span role="img" aria-label={platform === "ios" ? "iOS" : "macOS"} className="inline-flex shrink-0 [&>svg]:size-full" style={{ width: size, height: size }} dangerouslySetInnerHTML={{ __html: appleSvg }} />;
    case "linux": return <Server size={size} color="#e0a23a" aria-label="Linux" />;
    default: return platform === "phone" ? <Smartphone size={size} /> : <Monitor size={size} />;
  }
}
