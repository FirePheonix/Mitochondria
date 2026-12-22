// Run with: npm run check
import assert from "node:assert/strict";
import { PARTS, SCENES, sceneVideo } from "./anatomy.ts";

// The analogy, one part each, the same as the website's anatomy.
const is = Object.fromEntries(PARTS.map((p) => [p.px, p.is]));
assert.equal(is.nucleus, "your main laptop");
assert.equal(is.membrane, "your network");
assert.equal(is.atp, "spare compute");
assert.equal(is.cell, "each device you add");
assert.equal(is.ribosome, "the worker on each device");
assert.equal(is.cytoplasm, "a job's workspace");
assert.equal(is.mito, "the whole of it");
assert.equal(PARTS.length, 7);

// Each story has a drawing now and room for a video later.
assert.deepEqual(SCENES.map((s) => s.id), ["fleet", "dropout", "patch"]);
for (const s of SCENES) assert.ok(s.title && s.text, s.id);
assert.equal(sceneVideo({ video: undefined }), null, "no link yet: the drawing plays");
assert.equal(sceneVideo({ video: "https://videos.example.com/fleet.mp4" }), "https://videos.example.com/fleet.mp4");
assert.equal(sceneVideo({ video: "http://videos.example.com/fleet.mp4" }), null, "https only");
assert.equal(sceneVideo({ video: "file:///C:/fleet.mp4" }), null, "never a file from disk");
assert.equal(sceneVideo({ video: "  " }), null);

console.log("anatomy: ok");
