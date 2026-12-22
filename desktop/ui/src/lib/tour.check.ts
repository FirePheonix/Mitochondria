// Run with: npm run check
import assert from "node:assert/strict";
import { finishTour, pageStep, TOUR_STEPS, tourDue, tourSteps, TOUR_KEY } from "./tour.ts";

const mem = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

const fresh = mem();
assert.equal(tourDue(fresh), true, "a first launch shows the tour");
finishTour(fresh);
assert.equal(tourDue(fresh), false, "finished or skipped, it stays away");
assert.equal(fresh.getItem(TOUR_KEY), "done");

const broken = { getItem: () => { throw new Error("storage off"); }, setItem: () => { throw new Error("storage off"); } };
assert.equal(tourDue(broken), false, "no storage: don't nag on every launch");
finishTour(broken);

// The tour walks the pages in the rail's order, opening each one as it goes.
assert.deepEqual(TOUR_STEPS.map((s) => s.page), ["home", "home", "devices", "jobs", "sessions", "terminals", "loom", "schedules", "home"]);
assert.deepEqual(TOUR_STEPS.map((s) => s.at), ["network", "home", "devices", "jobs", "sessions", "terminals", "loom", "schedules", "help"]);
// Each stop names its part of the cell, the same analogy the website uses.
assert.deepEqual(TOUR_STEPS.map((s) => s.px), ["nucleus", "mito", "cell", "ribosome", "cytoplasm", "cell", "ribosome", "nucleus", "mito"]);
assert.deepEqual(TOUR_STEPS[0].also, ["membrane"], "the network is the membrane, beside the nucleus");
assert.deepEqual(TOUR_STEPS[2].also, ["atp"], "a device's spare compute is its ATP");
// Three stops play a story.
assert.deepEqual(TOUR_STEPS.filter((s) => s.scene).map((s) => [s.at, s.scene]), [["network", "fleet"], ["jobs", "dropout"], ["sessions", "patch"]]);
// Parts that aren't on screen (a shares-only computer has no Jobs) are left out.
assert.deepEqual(tourSteps((at) => !["jobs", "loom"].includes(at)).map((s) => s.at), ["network", "home", "devices", "sessions", "terminals", "schedules", "help"]);

// Hovering a page's rail icon shows that page's character and what it's for.
assert.equal(pageStep("devices")?.px, "cell");
assert.equal(pageStep("home")?.px, "mito");
assert.equal(pageStep("home")?.at, "home", "the page's own stop, not the tour's last word");
assert.equal(pageStep("settings"), undefined, "no character, no card");
assert.equal(pageStep("help"), undefined, "only pages");

console.log("tour: ok");
