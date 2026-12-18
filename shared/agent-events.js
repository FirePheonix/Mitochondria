// Mitochondria shared: turn an agent's output into a transcript. No DOM, no
// dependencies, so the same file serves the desktop app, the web dashboard
// and the phone app (via Metro).
//
//   const t = new Transcript();
//   t.push(chunkText);          // any chunking: lines are buffered
//   t.entries(); t.todos(); t.result();
//
// The `claude -p --output-format stream-json --verbose` format is understood.
// Anything else (stderr noise, plain text, other agents) becomes `raw` lines,
// so nothing ever breaks on output it does not know.
//
// Entry kinds:
//   { kind: "text",   text }
//   { kind: "call",   id, tool, title, input }
//   { kind: "result", id, lines: string[], more: number, error: boolean }
//   { kind: "diff",   file, lines: { op: "+" | "-" | " ", text }[], more }
//   { kind: "raw",    text }

export const FOLD_LINES = 40; // a tool result shows this many lines, then "+N more"
const DIFF_FOLD = 120;
const MAX_ENTRIES = 5000;

const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
const base = (p) => String(p ?? "").split(/[\\/]/).filter(Boolean).pop() || String(p ?? "");
const oneLine = (s, n = 120) => {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? t.slice(0, n - 1) + "…" : t;
};

/** "Read(lib.rs)", "Bash(npm test)": the one-line heading of a tool call. */
export function callTitle(tool, input) {
  const i = isObj(input) ? input : {};
  const arg =
    i.file_path ?? i.path ?? i.notebook_path ??
    i.command ?? i.pattern ?? i.url ?? i.query ?? i.description ?? i.prompt ?? "";
  return `${tool}(${oneLine(arg, 100)})`;
}

function lineDiff(oldS, newS) {
  const out = [];
  for (const t of String(oldS ?? "").split("\n")) out.push({ op: "-", text: t });
  for (const t of String(newS ?? "").split("\n")) out.push({ op: "+", text: t });
  return out;
}

function foldDiff(file, lines) {
  const more = Math.max(0, lines.length - DIFF_FOLD);
  return { kind: "diff", file, lines: more ? lines.slice(0, DIFF_FOLD) : lines, more };
}

function resultText(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content.map((c) => (typeof c === "string" ? c : c?.text ?? "")).join("\n");
  }
  return content == null ? "" : String(content);
}

function foldResult(text) {
  let lines = text.split("\n");
  if (lines.length && lines[lines.length - 1] === "") lines.pop();
  const more = Math.max(0, lines.length - FOLD_LINES);
  if (more) lines = lines.slice(0, FOLD_LINES);
  return { lines, more };
}

export class Transcript {
  constructor() {
    this._entries = [];
    this._buf = "";
    this._errBuf = "";
    this._todos = [];
    this._result = null;
    this._meta = {};
    this._hidden = new Set(); // tool ids shown elsewhere (the pinned todo list)
    this._dropped = 0;
    this.version = 0; // bumps on every change, for cheap "did it change" checks
  }

  /** Feed stdout text, in any chunking. */
  push(text) {
    if (!text) return;
    this._buf += text;
    let at;
    while ((at = this._buf.indexOf("\n")) >= 0) {
      const line = this._buf.slice(0, at).replace(/\r$/, "");
      this._buf = this._buf.slice(at + 1);
      this._line(line);
    }
    // A runaway line without newline (binary spew) must not grow forever.
    if (this._buf.length > 4_000_000) this._buf = "";
  }

  /** Feed stderr (or other side-channel) text: always plain lines. */
  pushRaw(text) {
    if (!text) return;
    this._errBuf += text;
    let at;
    while ((at = this._errBuf.indexOf("\n")) >= 0) {
      const line = this._errBuf.slice(0, at).replace(/\r$/, "");
      this._errBuf = this._errBuf.slice(at + 1);
      this._add({ kind: "raw", text: line });
    }
  }

  entries() { return this._entries; }
  todos() { return this._todos; }
  result() { return this._result; }
  meta() { return this._meta; }
  /** Number of entries trimmed from the front once the cap was hit. */
  dropped() { return this._dropped; }

  _add(e) {
    this._entries.push(e);
    if (this._entries.length > MAX_ENTRIES) {
      this._entries.splice(0, 500);
      this._dropped += 500;
    }
    this.version++;
  }

  _line(line) {
    if (!line.trim()) return;
    if (line[0] !== "{") return this._add({ kind: "raw", text: line });
    let ev;
    try { ev = JSON.parse(line); } catch { return this._add({ kind: "raw", text: line }); }
    if (!isObj(ev) || typeof ev.type !== "string") return this._add({ kind: "raw", text: line });
    this._event(ev);
  }

  _event(ev) {
    switch (ev.type) {
      case "system":
        if (ev.subtype === "init") {
          this._meta = { model: ev.model, session: ev.session_id, cwd: ev.cwd, tools: ev.tools };
          this.version++;
        }
        return;
      case "assistant":
        for (const b of ev.message?.content ?? []) {
          if (b.type === "text" && b.text?.trim()) this._add({ kind: "text", text: b.text });
          else if (b.type === "tool_use") this._call(b);
        }
        return;
      case "user":
        for (const b of Array.isArray(ev.message?.content) ? ev.message.content : []) {
          if (b.type === "tool_result") this._toolResult(b);
        }
        return;
      case "result":
        this._result = {
          text: typeof ev.result === "string" ? ev.result : "",
          cost_usd: ev.total_cost_usd ?? ev.cost_usd ?? null,
          turns: ev.num_turns ?? 0,
          is_error: !!ev.is_error || (ev.subtype != null && ev.subtype !== "success"),
          duration_ms: ev.duration_ms ?? null,
        };
        this.version++;
        return;
      default:
        return; // unknown event types are ignored, not shown
    }
  }

  _call(b) {
    const input = isObj(b.input) ? b.input : {};
    if (b.name === "TodoWrite" && Array.isArray(input.todos)) {
      this._todos = input.todos.map((t) => ({
        text: String(t.content ?? t.activeForm ?? ""),
        done: t.status === "completed",
        active: t.status === "in_progress",
      }));
      this._hidden.add(b.id);
      this.version++;
      return;
    }
    this._add({ kind: "call", id: b.id, tool: b.name, title: callTitle(b.name, input), input });
    if (b.name === "Edit") {
      this._add(foldDiff(base(input.file_path), lineDiff(input.old_string, input.new_string)));
    } else if (b.name === "MultiEdit" && Array.isArray(input.edits)) {
      const lines = input.edits.flatMap((e, n) => [...(n ? [{ op: " ", text: "…" }] : []), ...lineDiff(e.old_string, e.new_string)]);
      this._add(foldDiff(base(input.file_path), lines));
    } else if (b.name === "Write" && typeof input.content === "string") {
      this._add(foldDiff(base(input.file_path), input.content.split("\n").map((text) => ({ op: "+", text }))));
    }
  }

  _toolResult(b) {
    if (this._hidden.has(b.tool_use_id)) return;
    const { lines, more } = foldResult(resultText(b.content));
    this._add({ kind: "result", id: b.tool_use_id, lines, more, error: !!b.is_error });
  }
}

// ----- the thread tree ----------------------------------------------------------

/**
 * Arrange jobs as a forest: an agent that was started by another (spec.parent)
 * hangs under it; agents of one orchestrator session (spec.group) with no
 * parent job hang under a synthetic node for the session. Everything else is
 * a root by itself. Children are oldest first, roots newest first.
 *
 * Node: { job | null, group | null, synthetic, children: Node[] }
 */
export function buildTree(jobs) {
  const byId = new Map(jobs.map((j) => [j.id, j]));
  const kids = new Map(); // parent job id -> jobs
  const orphans = []; // no resolvable parent
  for (const j of jobs) {
    const p = j.spec?.parent;
    if (p && p !== j.id && byId.has(p)) {
      if (!kids.has(p)) kids.set(p, []);
      kids.get(p).push(j);
    } else orphans.push(j);
  }
  const byCreated = (a, b) => (a.created_ms ?? 0) - (b.created_ms ?? 0) || String(a.id).localeCompare(String(b.id));
  const seen = new Set();
  const node = (j) => {
    seen.add(j.id);
    const children = (kids.get(j.id) ?? []).filter((c) => !seen.has(c.id)).sort(byCreated).map(node);
    return { job: j, group: j.spec?.group ?? null, synthetic: false, children };
  };

  // Which groups already have a real orchestrator job: a job in the group
  // that other jobs of the group name as their parent.
  const roots = [];
  const groups = new Map(); // group -> orphan jobs
  for (const j of orphans) {
    const g = j.spec?.group;
    if (!g) { roots.push(node(j)); continue; }
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(j);
  }
  for (const [g, members] of groups) {
    // An orphan that is the parent of others is the session's orchestrator.
    const lead = members.filter((m) => kids.has(m.id)).sort(byCreated)[0];
    if (lead || members.length === 1) {
      const rest = members.filter((m) => m !== lead);
      const top = lead ?? members[0];
      const n = node(top);
      if (lead) for (const m of rest.sort(byCreated)) n.children.push(node(m));
      roots.push(n);
    } else {
      const sorted = members.sort(byCreated);
      roots.push({ job: null, group: g, synthetic: true, children: sorted.map(node) });
    }
  }
  // Cycles (a -> b -> a) leave jobs unseen: show them as roots rather than lose them.
  for (const j of jobs) if (!seen.has(j.id)) roots.push(node(j));

  const stamp = (n) => (n.job ? n.job.created_ms ?? 0 : Math.max(0, ...n.children.map(stamp)));
  return roots.sort((a, b) => stamp(b) - stamp(a));
}

/** Depth-first list of tree nodes with their depth, for flat rendering. */
export function flattenTree(roots) {
  const out = [];
  const walk = (n, depth, last) => {
    out.push({ node: n, depth, last });
    n.children.forEach((c, i) => walk(c, depth + 1, i === n.children.length - 1));
  };
  roots.forEach((r) => walk(r, 0, true));
  return out;
}

// ----- adapters -------------------------------------------------------------------

function looksLikeClaude(lines) {
  for (const l of lines) {
    if (!l || l[0] !== "{") continue;
    try {
      const ev = JSON.parse(l);
      if (isObj(ev) && ["system", "assistant", "user", "result"].includes(ev.type) && (ev.session_id || ev.message || ev.subtype)) return true;
    } catch { /* partial or not JSON */ }
  }
  return false;
}

/**
 * Output formats Loom can turn into a transcript. With no match, Loom opens
 * the Terminal tab (raw output, colours kept). Add another harness by pushing
 * { name, detect(firstLines) -> bool, Transcript } here.
 */
export const adapters = [{ name: "claude", detect: looksLikeClaude, Transcript }];

export function pickAdapter(firstLines) {
  return adapters.find((a) => a.detect(firstLines)) ?? null;
}

// ----- one job's log, as every screen follows it ----------------------------------

const TERM_KEEP = 600_000; // characters of raw output kept for the Terminal view

/**
 * Follows one job's stored log chunks ({seq, stream, data}) in order, from any
 * mix of paged fetches and live events (duplicates are ignored). Picks a
 * transcript adapter from the first lines; with none, `tr` is a plain-lines
 * Transcript and `A` is null, and screens should show `term` instead.
 */
export class ThreadLog {
  constructor() {
    this.after = null; // last seq seen
    this.hold = ""; // stdout held back until an adapter is chosen
    this.tr = null;
    this.A = null;
    this.term = ""; // raw output with escape codes, newest TERM_KEEP chars
    this.final = false; // the job ended and every chunk has been fetched
    this.ver = 0;
  }

  /** @returns {boolean} false when the chunk was already seen */
  ingest(c) {
    if (this.after != null && c.seq <= this.after) return false;
    this.after = c.seq;
    const text = c.data ?? "";
    this.term += text;
    if (this.term.length > TERM_KEEP) {
      const cut = this.term.indexOf("\n", this.term.length - TERM_KEEP);
      this.term = this.term.slice(cut < 0 ? this.term.length - TERM_KEEP : cut + 1);
    }
    if (c.stream === "stderr") {
      if (this.tr) this.tr.pushRaw(text);
      else this.hold += text.endsWith("\n") ? text : text + "\n";
    } else if (this.tr) this.tr.push(text);
    else this.hold += text;
    this._decide();
    this.ver++;
    return true;
  }

  /** Call when the job has ended and its log is complete. */
  finish() {
    this.final = true;
    this._decide();
    this.ver++;
  }

  _decide() {
    if (this.tr) return;
    const complete = this.hold.split("\n").slice(0, -1);
    const A = pickAdapter(complete.slice(0, 8));
    if (!A && complete.length < 8 && !this.final) return;
    this.A = A;
    this.tr = new (A ? A.Transcript : Transcript)();
    this.tr.push(this.hold);
    this.hold = "";
  }
}

// ----- small helpers every screen shares ----------------------------------------------

export const TERMINAL_STATES = new Set(["succeeded", "failed", "cancelled", "timed_out", "memory_exceeded"]);
export const isLive = (j) => ["running", "assigned", "paused", "orphaned"].includes(j.state);

export function jobLabel(j) {
  const k = j.spec?.kind ?? {};
  if (j.spec?.name) return j.spec.name;
  if (k.type === "agent") return oneLine(k.prompt, 48);
  if (k.type === "shell") return oneLine(k.script, 48);
  return oneLine([k.program, ...(k.args ?? [])].join(" "), 48);
}

export function shortMs(ms) {
  if (ms == null || ms < 0) return "";
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`;
}

export function shortCount(n) {
  n = Number(n) || 0;
  return n >= 1_000_000 ? `${(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}k` : String(n);
}
