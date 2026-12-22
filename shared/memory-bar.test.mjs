import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const { segments, jobLine, summary } = createRequire(import.meta.url)("./memory-bar.js");

const device = (over = {}) => ({
  info: { platform: "android", reserve_mb: 1000 },
  resources: { mem_total_mb: 7300, mem_available_mb: 3000, mito_mem_mb: 38, share: {}, ...over },
});
const job = (id, mem, extra = {}) => ({ id, spec: { kind: { type: "agent", agent: "claude" }, resources: { mem_mb: 600 }, limits: {}, ...extra.spec }, mem_now_mb: mem, ...extra });

test("segments add up to total memory", () => {
  const jobs = [job("j1", 312, { spec: { name: "proto README" }, peak_mem_mb: 401 }), job("j2", 100)];
  for (const d of [device(), device({ share: { mem_mb: 2048 } }), device({ mem_available_mb: 100 })]) {
    const s = segments(d, jobs);
    assert.ok(Math.abs(s.reduce((a, x) => a + x.mb, 0) - 7300) < 0.001, JSON.stringify(s));
    assert.ok(s.every((x) => x.mb >= 0));
  }
  const s = segments(device(), jobs);
  assert.deepEqual(s.filter((x) => x.kind === "job").map((x) => x.label), ["proto README", "claude"]);
  assert.equal(s.find((x) => x.kind === "mito").mb, 38);
  assert.equal(s.find((x) => x.kind === "reserve").label, "kept for phone");
  assert.equal(s.over, false);
});

test("over the limit is flagged", () => {
  const s = segments(device({ share: { mem_mb: 256 } }), [job("j1", 300)]);
  assert.equal(s.over, true);
  assert.ok(s.every((x) => x.over));
  assert.equal(s.find((x) => x.kind === "free").mb, 0);
  assert.match(summary(device({ share: { mem_mb: 256 } }), s), /over the 256 MB limit.*new work waits/);
  assert.equal(segments(device({ share: { mem_mb: 256 } }), [job("j1", 200)]).over, false);
});

test("job line shows now, peak and limit", () => {
  assert.equal(jobLine(job("j1", 312, { peak_mem_mb: 401, spec: { limits: { max_mem_mb: 600 } } })), "312 MB now · peak 401 MB · limit 600 MB");
});

test("odd reports never overflow or go negative", () => {
  const s = segments({ info: {}, resources: { mem_total_mb: 1000, mem_available_mb: 5000, mito_mem_mb: 4000 } }, [job("j", 9000)]);
  assert.ok(s.reduce((a, x) => a + x.mb, 0) <= 1000.001);
  assert.ok(s.every((x) => x.mb >= 0));
  assert.deepEqual(segments({}, []).map((x) => x.mb), [0, 0, 0, 0]);
});

test("free for Mitochondria is what the scheduler offers", () => {
  // A phone kept a third of itself back, so a 2 GB share offered 345 MB.
  const phone = (over = {}) => ({ info: { platform: "android", reserve_mb: 2491 }, resources: { mem_total_mb: 7474, mem_available_mb: 2836, share: {}, ...over } });
  const free = (d) => Math.round(segments(d, []).find((x) => x.kind === "free").mb);
  assert.equal(free(phone()), 345);
  assert.equal(free(phone({ share: { mem_mb: 2048 } })), 2048);
  assert.equal(free(phone({ share: { mem_mb: 2048 }, mem_available_mb: 1500 })), 1500 - 768);
});
