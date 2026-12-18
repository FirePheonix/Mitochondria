import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Transcript, buildTree, flattenTree, pickAdapter, adapters } from "./agent-events.js";
import { ansiToSpans } from "./ansi.js";

const fixture = readFileSync(new URL("./fixtures/claude-stream.jsonl", import.meta.url), "utf8");

const feed = (text, size) => {
  const t = new Transcript();
  if (!size) t.push(text);
  else for (let i = 0; i < text.length; i += size) t.push(text.slice(i, i + size));
  return t;
};

test("fixture_builds_calls_results_and_a_final_answer", () => {
  const t = feed(fixture);
  const e = t.entries();
  const calls = e.filter((x) => x.kind === "call");
  assert.deepEqual(calls.map((c) => c.tool), ["Bash", "Read", "Write", "Edit"]);
  assert.equal(calls[0].title, "Bash(ls)");
  assert.equal(e[0].kind, "text");
  const res = e.filter((x) => x.kind === "result");
  assert.equal(res.length, 4);
  assert.deepEqual(res[0].lines, ["README", "src"]);
  assert.equal(res[1].error, true);
  assert.equal(res[3].lines[0].startsWith("The file /workspace/README"), true);
  assert.equal(t.todos().length, 3);
  assert.deepEqual(t.todos().map((x) => x.done), [false, false, false]);
  assert.equal(t.todos()[0].active, true);
  const r = t.result();
  assert.equal(r.text, "Created HELLO.md and updated README.");
  assert.equal(r.turns, 6);
  assert.equal(r.cost_usd, 0.0412);
  assert.equal(r.is_error, false);
  assert.equal(t.meta().model, "claude-sonnet-5-5");
  assert.equal(pickAdapter(fixture.split("\n").slice(0, 3)).name, "claude");
});

test("plain_lines_become_text_events", () => {
  const t = feed("npm WARN x\n");
  assert.deepEqual(t.entries(), [{ kind: "raw", text: "npm WARN x" }]);
  const u = feed("{not json\n[1,2]\n{\"a\":1}\n");
  assert.equal(u.entries().length, 3);
  assert.ok(u.entries().every((x) => x.kind === "raw"));
  assert.equal(pickAdapter(["npm WARN x", "hello"]), null);
});

test("long_tool_results_are_folded", () => {
  const big = Array.from({ length: 5000 }, (_, i) => `line ${i}`).join("\n");
  const ev = { type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t", content: big }] } };
  const t = feed(JSON.stringify(ev) + "\n");
  const r = t.entries()[0];
  assert.equal(r.lines.length, 40);
  assert.equal(r.more, 4960);
});

test("results_pair_with_calls_across_chunks", () => {
  const whole = feed(fixture);
  for (const size of [1, 7, 64]) {
    const t = feed(fixture, size);
    assert.deepEqual(t.entries(), whole.entries());
    assert.deepEqual(t.result(), whole.result());
  }
  const e = whole.entries();
  for (const r of e.filter((x) => x.kind === "result")) {
    assert.ok(e.some((c) => c.kind === "call" && c.id === r.id), "result has its call");
  }
});

test("edits_become_diffs", () => {
  const e = feed(fixture).entries();
  const diffs = e.filter((x) => x.kind === "diff");
  assert.equal(diffs.length, 2); // Write HELLO.md, Edit README
  assert.equal(diffs[0].file, "HELLO.md");
  assert.ok(diffs[0].lines.every((l) => l.op === "+"));
  assert.deepEqual(diffs[1].lines, [{ op: "-", text: "hello" }, { op: "+", text: "hello, Mitochondria" }]);
});

test("stderr_is_plain_lines_and_cannot_corrupt_json", () => {
  const t = new Transcript();
  const line = fixture.split("\n")[1];
  t.push(line.slice(0, 30));
  t.pushRaw("warning: something\n");
  t.push(line.slice(30) + "\n");
  assert.equal(t.entries().length, 2);
  assert.equal(t.entries()[0].kind, "raw");
  assert.equal(t.entries()[1].kind, "text");
});

const job = (id, created, spec = {}) => ({ id, created_ms: created, state: "running", spec: { kind: { type: "agent", agent: "claude", prompt: id }, ...spec } });

test("tree_groups_threads_by_group_and_parent", () => {
  const jobs = [
    job("c3", 40, { group: "g", parent: "o" }),
    job("o", 10, { group: "g" }),
    job("c1", 20, { group: "g", parent: "o" }),
    job("c2", 30, { group: "g", parent: "o" }),
  ];
  const t = buildTree(jobs);
  assert.equal(t.length, 1);
  assert.equal(t[0].job.id, "o");
  assert.deepEqual(t[0].children.map((c) => c.job.id), ["c1", "c2", "c3"]);
});

test("tree_makes_a_session_node_when_the_orchestrator_is_not_a_job", () => {
  const jobs = [job("a", 2, { group: "g" }), job("b", 1, { group: "g" }), job("solo", 5), job("other", 3, { group: "h" })];
  const t = buildTree(jobs);
  const g = t.find((n) => n.synthetic);
  assert.equal(g.group, "g");
  assert.deepEqual(g.children.map((c) => c.job.id), ["b", "a"]);
  assert.equal(t.length, 3); // solo, other (alone in h), g
  assert.equal(flattenTree(t).length, 5);
});

test("tree_survives_parent_cycles", () => {
  const t = buildTree([job("a", 1, { parent: "b" }), job("b", 2, { parent: "a" })]);
  assert.equal(flattenTree(t).length, 2);
});

test("adapters_are_a_registry", () => {
  assert.equal(adapters[0].name, "claude");
  assert.equal(adapters[0].Transcript, Transcript);
});

const flat = (lines) => lines.map((l) => l.map((s) => s.text).join(""));

test("colours_and_bold_survive", () => {
  const [line] = ansiToSpans("\x1b[1;31mred\x1b[0m plain \x1b[38;5;196mx\x1b[0m\x1b[38;2;1;2;3my\x1b[0m");
  assert.equal(line[0].text, "red");
  assert.equal(line[0].bold, true);
  assert.equal(line[0].fg, "#cd3131");
  assert.equal(line[1].text, " plain ");
  assert.equal(line[1].fg, null);
  assert.equal(line[2].fg, "#ff0000");
  assert.equal(line[3].fg, "#010203");
});

test("carriage_return_overwrites_the_line", () => {
  assert.deepEqual(flat(ansiToSpans("10%\r50%\r100%\nok")), ["100%", "ok"]);
  assert.deepEqual(flat(ansiToSpans("abcdef\r\x1b[Kxy")), ["xy"]);
  assert.deepEqual(flat(ansiToSpans("abc\b\bX")), ["aXc"]);
});

test("unknown_escape_sequences_are_dropped", () => {
  assert.deepEqual(flat(ansiToSpans("\x1b]0;title\x07hi\x1b[?25l\x1b[2J\x1b[3;4H there\x1b(B")), ["hi there"]);
  assert.deepEqual(flat(ansiToSpans("a\x1b]8;;http://x\x1b\\link\x1b]8;;\x1b\\")), ["alink"]);
});

import { ThreadLog } from "./agent-events.js";

test("thread_log_follows_chunks_in_any_order_and_picks_an_adapter", () => {
  const th = new ThreadLog();
  const lines = fixture.split("\n").filter(Boolean);
  lines.forEach((l, i) => th.ingest({ seq: i + 1, stream: "stdout", data: l + "\n" }));
  assert.equal(th.A.name, "claude");
  assert.equal(th.ingest({ seq: 3, stream: "stdout", data: "dup\n" }), false);
  assert.equal(th.tr.result().turns, 6);
  const plain = new ThreadLog();
  plain.ingest({ seq: 1, stream: "stdout", data: "hello\n" });
  assert.equal(plain.tr, null); // undecided until 8 lines or the job ends
  plain.finish();
  assert.equal(plain.A, null);
  assert.equal(plain.tr.entries()[0].text, "hello");
});
