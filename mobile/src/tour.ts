// The phone's first-run tour and each tab's part of the cell. The tour shows
// once, after pairing, until it's finished or skipped; Settings brings it
// back. A tab's header shows its character, and a long press on the tab
// shows its card. The words follow the desktop tour (desktop/ui/src/lib/tour.ts).

import type { Px, SceneId } from "./anatomy";

export type Tab = "index" | "jobs" | "live" | "terminals" | "phone";

/** What each tab is, as a part of the cell: its character, any other part it
 *  involves, and what it's for. */
export type TabPart = { px: Px; also?: Px[]; title: string; text: string };

export const TAB_PARTS: Record<Tab, TabPart> = {
  index: {
    px: "cell", also: ["atp"],
    title: "Every device is a cell",
    text: "Each laptop, desktop or phone you pair is a cell. Its spare memory and CPU is its ATP; work goes to the cell with the most ATP, and never takes what you're using.",
  },
  jobs: {
    px: "ribosome",
    title: "Ribosomes do the work",
    text: "A ribosome, the worker on each device, runs every job and streams its output back, live. If a device drops, the job starts again on another.",
  },
  live: {
    px: "cytoplasm",
    title: "Agents work in the cytoplasm",
    text: "Each agent works in its own copy of your repo on that device's disk, its cytoplasm. Follow along here as it works.",
  },
  terminals: {
    px: "cell",
    title: "A terminal inside any cell",
    text: "Open a shell or an agent on any device, as if you were sitting at it, and type into it from here.",
  },
  phone: {
    px: "atp",
    title: "This phone can make ATP too",
    text: "Share this phone and its spare memory and CPU become ATP for your network. It stops taking work when the battery runs low, and running jobs always finish.",
  },
};

/** One stop on the tour: the tab it opens behind the card, its part of the
 *  cell, any other part, and the story it plays, if any. */
export type TourStep = { tab: Tab; px: Px; also?: Px[]; scene?: SceneId; title: string; text: string };

const fromTab = (tab: Tab, scene?: SceneId): TourStep => ({ tab, ...TAB_PARTS[tab], ...(scene ? { scene } : {}) });

export const TOUR_STEPS: TourStep[] = [
  {
    tab: "index", px: "nucleus", also: ["membrane"], scene: "fleet",
    title: "Your main laptop is the nucleus",
    text: "Your network is one cell. The computer you paired with is its nucleus: the coordinator runs there and decides where each job goes. The membrane is your network: only devices you pair get in, and they talk directly, never through our servers.",
  },
  fromTab("index"),
  {
    tab: "jobs", px: "mito",
    title: "Mitochondria, the powerhouse",
    text: "Hand off work with +: a command, or a task for Claude Code, Codex or another agent. Mitochondria turns your other devices into energy for it.",
  },
  fromTab("jobs", "dropout"),
  fromTab("live", "patch"),
  fromTab("terminals"),
  fromTab("phone"),
  {
    tab: "index", px: "mito",
    title: "That's the cell",
    text: "Long-press any tab to meet its part again. Settings has the whole anatomy and the stories, under How it works.",
  },
];

/** The stops whose tab this phone shows (This phone is Android only). */
export function tourSteps(shown: (tab: Tab) => boolean): TourStep[] {
  return TOUR_STEPS.filter((s) => shown(s.tab));
}

export const TOUR_KEY = "mito-tour";
export const THEME_KEY = "mito-theme";
/** "open" from pairing until the welcome is finished, so closing the app midway comes back to it. */
export const WELCOME_KEY = "mito-welcome";

export type ThemePref = "system" | "dark" | "light";

/** A stored theme choice; anything else is the default, dark (as on the desktop). */
export function readThemePref(v: string | null | undefined): ThemePref {
  return v === "system" || v === "light" || v === "dark" ? v : "dark";
}

/** Due until finished or skipped. If storage failed to read, not due: it would show on every launch. */
export function tourDue(stored: string | null | undefined, readFailed = false): boolean {
  return !readFailed && stored !== "done";
}
