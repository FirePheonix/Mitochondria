import { useColorScheme } from "react-native";
import { usePrefsOrNull } from "./prefs";

// The Mitochondria palette, shared with the desktop app: warm paper and warm
// graphite, thin borders, an "ink" accent for the main action, and ember only
// for work that is running right now.
const light = {
  bg: "#efefeb",
  panel: "#fbfbf9",
  hover: "rgba(25,25,20,0.045)",
  active: "rgba(25,25,20,0.07)",
  group: "#f5f5f2",
  border: "rgba(25,25,20,0.085)",
  border2: "rgba(25,25,20,0.15)",
  text: "#191918",
  text2: "#3d3d3a",
  muted: "#62625e",
  faint: "#96968f",
  accent: "#191918",
  onAccent: "#fbfbf9",
  accentSoft: "rgba(25,25,20,0.075)",
  primaryBg: "#191918",
  primaryText: "#fbfbf9",
  btnBg: "rgba(25,25,20,0.055)",
  ember: "#e0582b",
  green: "#1f8a47",
  amber: "#b17812",
  red: "#c9413a",
  violet: "#7a4fd6",
  track: "rgba(25,25,20,0.08)",
  used: "rgba(25,25,20,0.28)",
  term: "#f5f5f2",
  /** Dots and dithering behind pages. */
  dots: "25,25,20",
  /** A soft fill for chips and tracks inside drawings. */
  chip2: "rgba(25,25,20,0.09)",
  shell: "#e7e7e2",
};

const dark: typeof light = {
  bg: "#131312",
  panel: "#1a1a19",
  hover: "rgba(255,255,245,0.045)",
  active: "rgba(255,255,245,0.08)",
  group: "#20201f",
  border: "rgba(255,255,245,0.075)",
  border2: "rgba(255,255,245,0.14)",
  text: "#e9e9e5",
  text2: "#c9c8c2",
  muted: "#9d9d98",
  faint: "#6a6a66",
  accent: "#f4f4f0",
  onAccent: "#121211",
  accentSoft: "rgba(255,255,245,0.09)",
  primaryBg: "#f4f4f0",
  primaryText: "#121211",
  btnBg: "rgba(255,255,245,0.07)",
  ember: "#ff7a45",
  green: "#5fc07e",
  amber: "#e7b24c",
  red: "#ef6b62",
  violet: "#ab8cf7",
  track: "rgba(255,255,255,0.08)",
  used: "rgba(233,233,229,0.28)",
  term: "#0f0f0e",
  dots: "255,255,245",
  chip2: "rgba(255,255,245,0.1)",
  shell: "#0e0e0d",
};

export type Theme = typeof light;

/** Dark or light, as chosen in Settings (dark unless changed; "system" follows the phone). */
export function useDark(): boolean {
  const system = useColorScheme();
  const pref = usePrefsOrNull()?.theme ?? "system";
  return pref === "system" ? system === "dark" : pref === "dark";
}

export function useTheme(): Theme {
  return useDark() ? dark : light;
}

export const mono = "monospace";

export const gb = (mb: number) => (mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.round(mb)} MB`);

export function dur(ms?: number) {
  if (ms == null || ms < 0) return "";
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

export function ago(ts?: number) {
  if (!ts) return "";
  const d = Date.now() - ts;
  if (d < 45_000) return "just now";
  if (d < 3_600_000) return `${Math.round(d / 60_000)}m ago`;
  if (d < 86_400_000) return `${Math.round(d / 3_600_000)}h ago`;
  return new Date(ts).toLocaleDateString();
}
