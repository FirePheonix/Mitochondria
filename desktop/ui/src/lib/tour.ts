// The first-run tour: shown once, until it's finished or skipped; the help
// menu brings it back.

export const TOUR_KEY = "mito.tour";

type Storage = { getItem(k: string): string | null; setItem(k: string, v: string): void };

/** The tour hasn't been finished or skipped yet. Without storage, never: it would show on every launch. */
export function tourDue(st: Storage): boolean {
  try {
    return st.getItem(TOUR_KEY) !== "done";
  } catch {
    return false;
  }
}

export function finishTour(st: Storage): void {
  try {
    st.setItem(TOUR_KEY, "done");
  } catch {
    /* storage is off */
  }
}

/** Ask the shell to show the tour now (the help menu's "Take the tour"). */
export function startTour(): void {
  window.dispatchEvent(new Event("mito:tour"));
}
