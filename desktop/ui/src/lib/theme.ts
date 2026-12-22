import { useEffect, useState } from "react";

export type ThemePref = "system" | "light" | "dark";
const KEY = "mito.theme";

const read = (): ThemePref => {
  try {
    const v = localStorage.getItem(KEY);
    // Dark unless the person picked otherwise.
    return v === "light" || v === "system" ? v : "dark";
  } catch {
    return "dark";
  }
};

const apply = (pref: ThemePref) => {
  const dark = pref === "dark" || (pref === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
  // Electron draws the window buttons; tell it which glyph colour to use.
  window.mito?.invoke("window_theme", { dark }).catch(() => {});
};

apply(read());

export function useTheme(): [ThemePref, (t: ThemePref) => void] {
  const [pref, setPref] = useState<ThemePref>(read);
  useEffect(() => {
    apply(pref);
    if (pref !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const on = () => apply("system");
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [pref]);
  return [
    pref,
    (t) => {
      try { localStorage.setItem(KEY, t); } catch { /* storage is off */ }
      setPref(t);
    },
  ];
}
