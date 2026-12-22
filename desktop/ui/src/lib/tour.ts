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
 *  opens behind the card, the part of the cell it is (see anatomy.ts), any
 *  other part it involves, and the story it plays, if any. */
export type TourStep = {
  at: string;
  page: "home" | "sessions" | "terminals" | "jobs" | "devices" | "loom" | "schedules";
  px: "mito" | "cell" | "atp" | "membrane" | "cytoplasm" | "nucleus" | "ribosome";
  also?: TourStep["px"][];
  scene?: "fleet" | "dropout" | "patch";
  title: string;
  text: string;
};

export const TOUR_STEPS: TourStep[] = [
  {
    at: "network", page: "home", px: "nucleus", also: ["membrane"], scene: "fleet",
    title: "This laptop is the nucleus",
    text: "Your network is one cell. This laptop is its nucleus: the coordinator runs here and decides where each job goes. The membrane is your network: only devices you pair get in, and they talk directly, never through our servers.",
  },
  {
    at: "home", page: "home", px: "mito",
    title: "Mitochondria, the powerhouse",
    text: "Hand off work here, or with +: a command, or a task for Claude Code, Codex or another agent. It turns your other devices into energy for it.",
  },
  {
    at: "devices", page: "devices", px: "cell", also: ["atp"],
    title: "Every device is a cell",
    text: "Each laptop, desktop or phone you pair is a cell. Its spare memory and CPU is its ATP; work goes to the cell with the most ATP, and never takes what you're using.",
  },
  {
    at: "jobs", page: "jobs", px: "ribosome", scene: "dropout",
    title: "Ribosomes do the work",
    text: "A ribosome, the worker on each device, runs every job and streams its output back here, live. If a device drops, the job starts again on another.",
  },
  {
    at: "sessions", page: "sessions", px: "cytoplasm", scene: "patch",
    title: "Agents work in the cytoplasm",
    text: "Each agent works in its own copy of your repo on that device's disk, its cytoplasm. Read along, reply, and bring the changes home when they're ready.",
  },
  {
    at: "terminals", page: "terminals", px: "cell",
    title: "A terminal inside any cell",
    text: "Open a shell or an agent on any device, as if you were sitting at it.",
  },
  {
    at: "loom", page: "loom", px: "ribosome",
    title: "Every ribosome, at once",
    text: "Loom shows every agent on every device as it works, on one screen.",
  },
  {
    at: "schedules", page: "schedules", px: "nucleus",
    title: "The nucleus keeps time",
    text: "Work that runs on a clock. The nucleus starts it when it's due, on whichever cell has the ATP to spare.",
  },
  {
    at: "help", page: "home", px: "mito",
    title: "That's the cell",
    text: "Rest on any icon to meet its part again. Help has the whole anatomy and the stories, under How it works.",
  },
];

/** The steps whose part is on screen. */
export function tourSteps(shown: (at: string) => boolean): TourStep[] {
  return TOUR_STEPS.filter((s) => shown(s.at));
}

/** A page's own stop (its character and what it's for), for the rail's hover card and the page's header. */
export function pageStep(page: string): TourStep | undefined {
  return TOUR_STEPS.find((s) => s.at === page && s.page === page);
}
