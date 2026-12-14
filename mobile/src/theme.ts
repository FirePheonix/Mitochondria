import { useColorScheme } from "react-native";

// The SwiftDL / Weft dashboard palette.
const light = {
  bg: "#f3f3f5",
  panel: "#ffffff",
  hover: "rgba(15,15,25,0.04)",
  active: "rgba(15,15,25,0.065)",
  group: "#f8f8fa",
  border: "rgba(15,15,25,0.08)",
  border2: "rgba(15,15,25,0.13)",
  text: "#17171c",
  text2: "#3c3d45",
  muted: "#6c6e78",
  faint: "#a2a4ad",
  accent: "#007aff",
  accentSoft: "rgba(0,122,255,0.1)",
  primaryBg: "#18181b",
  primaryText: "#ffffff",
  btnBg: "rgba(15,15,25,0.055)",
  green: "#23864f",
  amber: "#b9780c",
  red: "#cf4540",
  violet: "#7c5cd6",
  track: "rgba(15,15,25,0.08)",
  used: "rgba(23,23,28,0.28)",
  term: "#fafafb",
};

const dark: typeof light = {
  bg: "#090a0c",
  panel: "#101114",
  hover: "rgba(255,255,255,0.035)",
  active: "rgba(255,255,255,0.065)",
  group: "#141519",
  border: "rgba(255,255,255,0.07)",
  border2: "rgba(255,255,255,0.12)",
  text: "#eef0f3",
  text2: "#c7cad1",
  muted: "#8a8e98",
  faint: "#5c6069",
  accent: "#0a84ff",
  accentSoft: "rgba(10,132,255,0.16)",
  primaryBg: "#eceef1",
  primaryText: "#0e0f12",
  btnBg: "rgba(255,255,255,0.07)",
  green: "#3fa877",
  amber: "#d9a03e",
  red: "#e0605a",
  violet: "#9d84f0",
  track: "rgba(255,255,255,0.08)",
  used: "rgba(238,240,243,0.28)",
  term: "#0b0c0e",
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
