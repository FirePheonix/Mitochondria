import { useColorScheme } from "react-native";

// The Mitochondria palette: flat, quiet surfaces, thin borders, an "ink" accent (near-black on light, near-white on dark).
const light = {
  bg: "#fafaf8",
  panel: "#ffffff",
  hover: "rgba(18,18,17,0.04)",
  active: "rgba(18,18,17,0.065)",
  group: "#f4f4f1",
  border: "rgba(18,18,17,0.09)",
  border2: "rgba(18,18,17,0.15)",
  text: "#121211",
  text2: "#3d3d3a",
  muted: "#6b6b66",
  faint: "#a3a39d",
  accent: "#121211",
  onAccent: "#fafaf8",
  accentSoft: "rgba(18,18,17,0.1)",
  primaryBg: "#121211",
  primaryText: "#fafaf8",
  btnBg: "rgba(18,18,17,0.055)",
  green: "#23864f",
  amber: "#b9780c",
  red: "#cf4540",
  violet: "#8a7f6a",
  track: "rgba(15,15,25,0.08)",
  used: "rgba(18,18,17,0.28)",
  term: "#f4f4f1",
};

const dark: typeof light = {
  bg: "#09090a",
  panel: "#0f0f10",
  hover: "rgba(255,255,245,0.035)",
  active: "rgba(255,255,245,0.065)",
  group: "#131314",
  border: "rgba(255,255,245,0.08)",
  border2: "rgba(255,255,245,0.14)",
  text: "#eeede8",
  text2: "#c9c8c2",
  muted: "#8e8d87",
  faint: "#5f5e5a",
  accent: "#eeede8",
  onAccent: "#09090a",
  accentSoft: "rgba(238,237,232,0.14)",
  primaryBg: "#eeede8",
  primaryText: "#09090a",
  btnBg: "rgba(255,255,245,0.07)",
  green: "#3fa877",
  amber: "#d9a03e",
  red: "#e0605a",
  violet: "#a39a86",
  track: "rgba(255,255,255,0.08)",
  used: "rgba(238,237,232,0.28)",
  term: "#0b0b0c",
};

export type Theme = typeof light;

export function useTheme(): Theme {
  return useColorScheme() === "dark" ? dark : light;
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
