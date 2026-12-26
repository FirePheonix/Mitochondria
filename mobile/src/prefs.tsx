// What the phone remembers about how you like it: the theme (dark first, as
// on the desktop) and whether the tour has been seen. Kept on the phone only.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { kvGet, kvSet } from "./kv";
import { THEME_KEY, TOUR_KEY, WELCOME_KEY, readThemePref, tourDue, type ThemePref } from "./tour";

interface Prefs {
  ready: boolean;
  theme: ThemePref;
  setTheme: (p: ThemePref) => void;
  /** The tour is showing (first run, or asked for again). */
  touring: boolean;
  startTour: () => void;
  /** Finished or skipped: it won't come back by itself. */
  endTour: () => void;
  /** Paired, but the welcome isn't finished. */
  welcoming: boolean;
  setWelcoming: (on: boolean) => void;
}

const Ctx = createContext<Prefs | null>(null);

/** The prefs, or null outside the provider (the theme then follows the system). */
export const usePrefsOrNull = () => useContext(Ctx);

export function usePrefs(): Prefs {
  const p = useContext(Ctx);
  if (!p) throw new Error("usePrefs outside PrefsProvider");
  return p;
}

const read = (k: string) => kvGet(k);
const write = (k: string, v: string) => { kvSet(k, v).catch(() => {}); };

export function PrefsProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [theme, setThemeState] = useState<ThemePref>("dark");
  const [touring, setTouring] = useState(false);
  const [welcoming, setWelcomingState] = useState(false);

  useEffect(() => {
    Promise.all([read(THEME_KEY).catch(() => null), read(TOUR_KEY).then((v) => ({ v, failed: false }), () => ({ v: null, failed: true })), read(WELCOME_KEY).catch(() => null)]).then(
      ([th, tour, welcome]) => {
        setThemeState(readThemePref(th));
        setTouring(tourDue(tour.v, tour.failed));
        setWelcomingState(welcome === "open");
        setReady(true);
      },
    );
  }, []);

  const setTheme = useCallback((p: ThemePref) => { setThemeState(p); write(THEME_KEY, p); }, []);
  const startTour = useCallback(() => setTouring(true), []);
  const endTour = useCallback(() => { setTouring(false); write(TOUR_KEY, "done"); }, []);

  const setWelcoming = useCallback((on: boolean) => { setWelcomingState(on); write(WELCOME_KEY, on ? "open" : "done"); }, []);

  const value = useMemo(
    () => ({ ready, theme, setTheme, touring, startTour, endTour, welcoming, setWelcoming }),
    [ready, theme, setTheme, touring, startTour, endTour, welcoming, setWelcoming],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
