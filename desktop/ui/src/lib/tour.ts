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

/** One stop on the tour: the rail part it points at (`data-tour`), the page it
 *  opens behind the card, and the character that stands for it ("logo" is the
 *  Mitochondria mark itself). */
export type TourStep = {
  at: string;
  page: "home" | "sessions" | "terminals" | "jobs" | "devices" | "loom" | "schedules";
  px: "logo" | "mito" | "cell" | "atp" | "membrane" | "cytoplasm" | "nucleus" | "ribosome";
  title: string;
  text: string;
};

export const TOUR_STEPS: TourStep[] = [
  { at: "network", page: "home", px: "logo", title: "Your network", text: "This computer runs the coordinator that keeps every device in step. Click the mark for its address, to add a device, or for settings." },
  { at: "home", page: "home", px: "mito", title: "Home: hand off work", text: "Run a command or give a task to Claude Code, Codex or another agent, here or with +. Mitochondria puts it on whichever device has the most room." },
  { at: "devices", page: "devices", px: "cell", title: "Devices: every one is a cell", text: "Laptops, desktops and phones you've paired, with their spare memory (their ATP), and which agents are installed and signed in." },
  { at: "jobs", page: "jobs", px: "ribosome", title: "Jobs, wherever they run", text: "A worker on each device runs the work and streams its output back here, live. Stop, pause or rerun any of it." },
  { at: "sessions", page: "sessions", px: "cytoplasm", title: "Sessions: agents at work", text: "Each agent works in its own copy of your repo on that device's disk. Read along, reply, and take the changes when they're ready." },
  { at: "terminals", page: "terminals", px: "membrane", title: "Terminals, through the membrane", text: "Open a shell or an agent on any device, as if you were sitting at it." },
  { at: "loom", page: "loom", px: "nucleus", title: "Loom: everything at once", text: "Every agent on every device, as it works, on one screen." },
  { at: "schedules", page: "schedules", px: "atp", title: "Schedules", text: "Work that runs on a clock, on whichever device has energy to spare when it's due." },
  { at: "help", page: "home", px: "mito", title: "That's the cell", text: "Hover any character for its name. The tour is here under Help whenever you want it again." },
];

/** The steps whose part is on screen. */
export function tourSteps(shown: (at: string) => boolean): TourStep[] {
  return TOUR_STEPS.filter((s) => shown(s.at));
}

/** A page's own stop (its character and what it's for), for the rail's hover card and the page's header. */
export function pageStep(page: string): TourStep | undefined {
  return TOUR_STEPS.find((s) => s.at === page && s.page === page);
}
