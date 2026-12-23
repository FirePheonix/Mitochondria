import test from "node:test";
import assert from "node:assert/strict";
import { clipboardKey, clipboardText, createFeed } from "./terminal.js";

const chunk = (seq, data = `c${seq}`) => ({ seq, stream: "stdout", data, ts_ms: 0 });

function store(chunks) {
  return async (path) => {
    const m = /after=(\d+)/.exec(path);
    const after = m ? Number(m[1]) : -1;
    return chunks.filter((c) => c.seq > after).slice(0, 2);
  };
}

test("replays every page of the stored log in order", async () => {
  const out = [];
  const feed = createFeed({ jobId: "j", getJson: store([0, 1, 2, 3, 4].map((n) => chunk(n))), write: (c) => out.push(c.seq) });
  await feed.replay();
  assert.deepEqual(out, [0, 1, 2, 3, 4]);
});

test("live chunks during the replay are held, then written once", async () => {
  const out = [];
  const log = [0, 1, 2].map((n) => chunk(n));
  const feed = createFeed({ jobId: "j", getJson: store(log), write: (c) => out.push(c.seq) });
  const done = feed.replay();
  feed.live(chunk(1));
  feed.live(chunk(3));
  log.push(chunk(3));
  await done;
  assert.deepEqual(out, [0, 1, 2, 3]);
  feed.live(chunk(3));
  feed.live(chunk(4));
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(out, [0, 1, 2, 3, 4]);
});

test("a gap in the live stream is filled from the stored log", async () => {
  const out = [];
  const log = [0, 1, 2, 3, 4].map((n) => chunk(n));
  const feed = createFeed({ jobId: "j", getJson: store(log.slice(0, 1)), write: (c) => out.push(c.seq) });
  await feed.replay();
  const full = store(log);
  const feed2 = createFeed({ jobId: "j", getJson: full, write: (c) => out.push(100 + c.seq) });
  await feed2.replay();
  feed2.live(chunk(7));
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(out.slice(1), [100, 101, 102, 103, 104, 107]);
});

test("polling picks up output that arrives later", async () => {
  const pages = [[{ seq: 0, data: "a" }], [], [{ seq: 1, data: "b" }], []];
  const store = [];
  let calls = 0;
  const getJson = async (path) => {
    calls++;
    const after = Number(new URL(path, "http://x").searchParams.get("after") ?? -1);
    return store.filter((c) => c.seq > after);
  };
  store.push(...pages[0]);
  const out = [];
  const feed = createFeed({ jobId: "j", getJson, write: (c) => out.push(c.data) });
  await feed.replay();
  store.push(...pages[2]);
  await feed.poll();
  await feed.poll();
  assert.deepEqual(out, ["a", "b"]);
  assert.ok(calls >= 3);
});

test("what an agent puts on the clipboard (OSC 52) is decoded", () => {
  const url = "https://claude.ai/oauth/authorize?code=true&client_id=9d1c&state=abc";
  assert.equal(clipboardText(`c;${Buffer.from(url).toString("base64")}`), url);
  assert.equal(clipboardText(`;${Buffer.from("héllo ✓").toString("base64")}`), "héllo ✓", "UTF-8, and no target named");
  assert.equal(clipboardText("c;?"), null, "a request to read the clipboard is refused");
  assert.equal(clipboardText("c;"), null);
  assert.equal(clipboardText("c;not base64!"), null);
});

test("Ctrl+C copies a selection, else interrupts; Ctrl+V pastes", () => {
  const key = (k, mods = {}) => ({ type: "keydown", key: k, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...mods });
  assert.equal(clipboardKey(key("c", { ctrlKey: true }), true), "copy");
  assert.equal(clipboardKey(key("c", { ctrlKey: true }), false), null, "nothing selected: Ctrl+C reaches the program");
  assert.equal(clipboardKey(key("C", { ctrlKey: true, shiftKey: true }), false), "copy", "Ctrl+Shift+C always copies");
  assert.equal(clipboardKey(key("c", { metaKey: true }), true), "copy", "Cmd+C on a Mac");
  assert.equal(clipboardKey(key("v", { ctrlKey: true }), false), "paste");
  assert.equal(clipboardKey(key("V", { ctrlKey: true, shiftKey: true }), false), "paste");
  assert.equal(clipboardKey(key("Insert", { shiftKey: true }), false), "paste", "Shift+Insert");
  assert.equal(clipboardKey(key("v"), false), null, "plain typing");
  assert.equal(clipboardKey(key("c", { ctrlKey: true, altKey: true }), true), null);
  assert.equal(clipboardKey({ ...key("v", { ctrlKey: true }), type: "keyup" }, false), null, "only on key down");
});
