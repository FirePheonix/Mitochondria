// Run with: npm run check
import assert from "node:assert/strict";
import { finishTour, tourDue, TOUR_KEY } from "./tour.ts";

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

console.log("tour: ok");
