// Mitochondria Loom: every agent on every device, as it works.
//
//   import { mountLoom } from "./loom.js";
//   const unmount = mountLoom(rootElement, io);
//
// io is the only thing that differs between the desktop app and the dashboard:
//   getJson(path)            -> Promise<any>   GET a coordinator API path
//   onEvent?(cb)             -> unsubscribe    live /api/events messages (optional;
//                                               without it Loom polls every 2s)
//   mountTerminal?(el, job)  -> dispose        interactive terminal for jobs that
//                                               have spec.pty (optional; without
//                                               it, or for jobs without a pty,
//                                               the Terminal tab is a read-only
//                                               colour view of the output)
//
// Strict-CSP friendly: no inline script or handler, no eval, DOM built with
// textContent only (agent output is never parsed as HTML).

import { ThreadLog, buildTree, flattenTree, isLive, jobLabel, shortMs, shortCount } from "./agent-events.js";
import { ansiToSpans } from "./ansi.js";

const POLL_MS = 2000;
const PAGE = 1000;
const TERM_LINES = 1500;
const MAX_FINISHED = 30;
const LANE_HUES = [215, 160, 35, 300, 5, 85, 255, 190];

function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k === "style") el.style.cssText = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? "" : v);
    }
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c)));
  return el;
}

const laneHue = (id) => {
  let x = 0;
  for (const c of String(id ?? "")) x = (x * 31 + c.charCodeAt(0)) >>> 0;
  return LANE_HUES[x % LANE_HUES.length];
};
const laneColor = (id) => `hsl(${laneHue(id)} 62% 58%)`;

const STATE_LABEL = {
  queued: "queued", assigned: "starting", running: "running", orphaned: "device lost", paused: "paused",
  succeeded: "done", failed: "failed", cancelled: "cancelled", timed_out: "timed out", memory_exceeded: "out of memory",
};
const stateClass = (s) =>
  ({ running: "run", assigned: "run", paused: "pause", orphaned: "warn", queued: "wait", succeeded: "ok" })[s] ?? "bad";
const money = (v) => (v == null ? "" : v < 0.01 ? "<$0.01" : `$${v.toFixed(2)}`);

export function mountLoom(root, io) {
  const S = {
    jobs: new Map(),
    devices: new Map(),
    threads: new Map(),
    open: [], // job ids in the switcher
    active: null,
    split: 1, // 1, 2 or 4 panes
    lane: null, // device id filter
    panes: new Map(), // job id -> pane controller
    dirty: true,
    dead: false,
    err: null,
  };

  // ----- data ---------------------------------------------------------------------

  const thread = (id) => {
    let t = S.threads.get(id);
    if (!t) {
      t = new ThreadLog();
      t.id = id;
      t.busy = false;
      S.threads.set(id, t);
    }
    return t;
  };

  function ingest(t, c) {
    if (t.ingest(c)) S.dirty = true;
  }

  async function pull(t) {
    if (t.busy || S.dead) return;
    t.busy = true;
    try {
      for (let i = 0; i < 40; i++) {
        const q = t.after == null ? "" : `?after=${t.after}`;
        const chunks = await io.getJson(`/api/jobs/${encodeURIComponent(t.id)}/logs${q}`);
        if (S.dead) return;
        for (const c of chunks ?? []) ingest(t, c);
        if (!chunks || chunks.length < PAGE) break;
      }
      const j = S.jobs.get(t.id);
      if (j && !isLive(j) && j.state !== "queued" && !t.final) t.finish();
    } catch {
      /* retried on the next tick */
    } finally {
      t.busy = false;
      schedule();
    }
  }

  async function refresh() {
    try {
      const [jobs, devices] = await Promise.all([io.getJson("/api/jobs?limit=500"), io.getJson("/api/devices")]);
      if (S.dead) return;
      S.jobs = new Map(jobs.map((j) => [j.id, j]));
      S.devices = new Map(devices.map((d) => [d.info.device_id, d]));
      S.err = null;
    } catch (e) {
      S.err = String(e?.message ?? e);
    }
    S.dirty = true;
    for (const id of visibleIds()) pull(thread(id));
    render();
  }

  const onEvent = (ev) => {
    if (S.dead || !ev) return;
    if (ev.type === "job") S.jobs.set(ev.job.id, ev.job);
    else if (ev.type === "device") S.devices.set(ev.device.info.device_id, ev.device);
    else if (ev.type === "log") {
      const t = S.threads.get(ev.job_id);
      if (t && t.after != null && ev.chunk.seq === t.after + 1) ingest(t, ev.chunk);
      else if (t) pull(t);
      return schedule();
    } else if (ev.type === "lagged") return void refresh();
    S.dirty = true;
    schedule();
  };
  const unsub = io.onEvent?.(onEvent);

  // ----- selection ------------------------------------------------------------------

  const visibleIds = () => {
    const n = S.split;
    const i = Math.max(0, S.open.indexOf(S.active));
    const start = Math.floor(i / n) * n;
    return S.open.slice(start, start + n);
  };

  function openThread(id) {
    if (!S.open.includes(id)) S.open.push(id);
    S.active = id;
    pull(thread(id));
    S.dirty = true;
    render();
  }
  function closeThread(id) {
    const i = S.open.indexOf(id);
    if (i < 0) return;
    S.open.splice(i, 1);
    if (S.active === id) S.active = S.open[Math.min(i, S.open.length - 1)] ?? null;
    S.panes.get(id)?.dispose();
    S.panes.delete(id);
    S.dirty = true;
    render();
  }
  function activate(id) {
    if (!id || S.active === id) return;
    S.active = id;
    for (const v of visibleIds()) pull(thread(v));
    S.dirty = true;
    render();
  }
  function cycleSplit() {
    S.split = S.split === 1 ? 2 : S.split === 2 ? 4 : 1;
    for (const v of visibleIds()) pull(thread(v));
    S.dirty = true;
    render();
  }

  const onKey = (e) => {
    if (S.dead || !root.isConnected || root.offsetParent === null) return;
    if (!(e.ctrlKey || e.altKey) || e.metaKey) return;
    if (/^[1-9]$/.test(e.key)) {
      const id = S.open[Number(e.key) - 1];
      if (id) { e.preventDefault(); activate(id); }
    } else if (e.key === "Tab" && e.ctrlKey && S.open.length > 1) {
      e.preventDefault();
      const i = S.open.indexOf(S.active);
      const n = S.open.length;
      activate(S.open[(i + (e.shiftKey ? n - 1 : 1)) % n]);
    }
  };
  document.addEventListener("keydown", onKey);

  // ----- skeleton ---------------------------------------------------------------------

  const lanesEl = h("div", { class: "lm-lanes" });
  const treeEl = h("div", { class: "lm-tree" });
  const panesEl = h("div", { class: "lm-panes" });
  const stripEl = h("div", { class: "lm-strip" });
  const side = h("aside", { class: "lm-side" }, h("div", { class: "lm-h" }, "Lanes"), lanesEl, h("div", { class: "lm-h" }, "Threads"), treeEl);
  const main = h("section", { class: "lm-main" }, panesEl, stripEl);
  root.classList.add("loom");
  root.replaceChildren(side, main);

  // Rebuild a region only when what it shows changed (a log line should not
  // redraw the thread list).
  const sigs = new WeakMap();
  const memo = (el, sig, build) => {
    if (sigs.get(el) === sig) return;
    sigs.set(el, sig);
    build();
  };
  const tick2 = () => Math.floor(Date.now() / 2000);

  // ----- side: lanes and threads ----------------------------------------------------------

  function shownJobs() {
    const all = [...S.jobs.values()].filter((j) => j.spec?.kind?.type === "agent" || j.spec?.group || j.spec?.parent || isLive(j));
    const live = all.filter((j) => isLive(j) || j.state === "queued");
    const done = all.filter((j) => !isLive(j) && j.state !== "queued").sort((a, b) => (b.finished_ms ?? b.created_ms) - (a.finished_ms ?? a.created_ms));
    let list = [...live, ...done.slice(0, MAX_FINISHED)];
    if (S.lane) list = list.filter((j) => j.device_id === S.lane);
    return list;
  }

  const devName = (id) => S.devices.get(id)?.info?.name ?? (id ? id.slice(0, 6) : "waiting");

  function renderLanes() {
    const live = [...S.jobs.values()].filter((j) => isLive(j) || j.state === "queued");
    memo(lanesEl, JSON.stringify([S.lane, [...S.devices.values()].map((d) => [d.info.device_id, d.info.name, d.online, d.resources?.battery]), live.map((j) => j.device_id)]), () => drawLanes(live));
  }
  function drawLanes(live) {
    const rows = [];
    const all = h("button", { class: "lm-lane" + (S.lane ? "" : " on"), onclick: () => { S.lane = null; S.dirty = true; render(); } },
      h("span", { class: "lm-lane-name", text: "All devices" }), h("span", { class: "lm-count", text: String(live.length) }));
    rows.push(all);
    const devs = [...S.devices.values()].filter((d) => d.online || live.some((j) => j.device_id === d.info.device_id));
    devs.sort((a, b) => a.info.name.localeCompare(b.info.name));
    for (const d of devs) {
      const id = d.info.device_id;
      const n = live.filter((j) => j.device_id === id).length;
      const bat = d.resources?.battery;
      rows.push(h("button", { class: "lm-lane" + (S.lane === id ? " on" : ""), style: `--lane:${laneColor(id)}`, title: d.online ? "Online" : "Offline", onclick: () => { S.lane = S.lane === id ? null : id; S.dirty = true; render(); } },
        h("span", { class: "lm-lane-bar" }),
        h("span", { class: "lm-lane-name", text: d.info.name }),
        h("span", { class: "lm-lane-meta", text: [d.info.platform, bat ? `${Math.round(bat.percent)}%${bat.charging ? "+" : ""}` : null].filter(Boolean).join(" · ") }),
        h("span", { class: "lm-count" + (n ? " live" : ""), text: String(n) })));
    }
    lanesEl.replaceChildren(...rows);
  }

  function renderTree() {
    const jobs = shownJobs();
    memo(treeEl, JSON.stringify([S.active, S.err, tick2(), jobs.map((j) => [j.id, j.state, j.device_id, j.activity, j.started_ms, j.finished_ms, j.spec?.name, j.spec?.parent, j.spec?.group])]), () => drawTree(jobs));
  }
  function drawTree(jobs) {
    if (!jobs.length) {
      treeEl.replaceChildren(h("div", { class: "lm-empty" },
        h("b", { text: S.err ? "Can't reach the coordinator" : "No agents yet" }),
        h("span", { text: S.err ?? "Start one with `mito agent claude \"…\"` or New job, and it shows up here." })));
      return;
    }
    const flat = flattenTree(buildTree(jobs));
    const now = Date.now();
    const rows = flat.map(({ node, depth, last }) => {
      const pad = h("span", { class: "lm-twig", style: `width:${depth * 14}px` });
      const glyph = depth ? h("span", { class: "lm-conn", text: last ? "└─" : "├─" }) : null;
      if (node.synthetic) {
        return h("div", { class: "lm-row session" }, pad, h("span", { class: "lm-conn", text: "◆" }), h("span", { class: "lm-label", text: "Orchestrator session" }), h("span", { class: "lm-sub", text: node.group }));
      }
      const j = node.job;
      const a = j.activity;
      const note = isLive(j) && a?.now && !a.done ? a.now : STATE_LABEL[j.state] ?? j.state;
      const end = j.finished_ms ?? now;
      const el = j.started_ms ? shortMs(end - j.started_ms) : "";
      const meta = [devName(j.device_id), el, a?.cost_usd != null ? money(a.cost_usd) : ""].filter(Boolean).join(" · ");
      return h("button", { class: "lm-row" + (S.active === j.id ? " on" : ""), style: `--lane:${laneColor(j.device_id)}`, onclick: () => openThread(j.id), title: jobLabel(j) },
        h("span", { class: "lm-lane-bar" }), pad, glyph,
        h("span", { class: `lm-dot ${stateClass(j.state)}` }),
        h("span", { class: "lm-body" },
          h("span", { class: "lm-label", text: jobLabel(j) }),
          h("span", { class: "lm-sub", text: note }),
          h("span", { class: "lm-sub dim", text: meta })));
    });
    treeEl.replaceChildren(...rows);
  }

  // ----- the switcher -------------------------------------------------------------------------

  function renderStrip() {
    memo(stripEl, JSON.stringify([S.active, S.split, S.open.map((id) => [id, S.jobs.get(id)?.state, S.jobs.get(id)?.device_id])]), drawStrip);
  }
  function drawStrip() {
    const tabs = S.open.map((id, i) => {
      const j = S.jobs.get(id);
      return h("button", { class: "lm-tab" + (id === S.active ? " on" : ""), style: `--lane:${laneColor(j?.device_id)}`, onclick: () => activate(id), title: `Ctrl+${i + 1}` },
        h("span", { class: "lm-tabn", text: String(i + 1) }),
        h("span", { class: `lm-dot ${j ? stateClass(j.state) : "wait"}` }),
        h("span", { class: "lm-tabl", text: j ? jobLabel(j) : id.slice(0, 8) }),
        h("span", { class: "lm-x", text: "×", title: "Close", onclick: (e) => { e.stopPropagation(); closeThread(id); } }));
    });
    const split = h("button", { class: "lm-split" + (S.split > 1 ? " on" : ""), title: "Show 1, 2 or 4 transcripts at once", onclick: cycleSplit }, `⊞ Split ${S.split}`);
    const hint = h("span", { class: "lm-hint", text: "Ctrl+1…9 switch · Ctrl+Tab next" });
    stripEl.replaceChildren(h("div", { class: "lm-tabs" }, tabs), hint, split);
  }

  // ----- panes ----------------------------------------------------------------------------------

  function spanEl(s) {
    const el = document.createElement("span");
    el.textContent = s.text;
    const st = [];
    if (s.fg) st.push(`color:${s.fg}`);
    if (s.bg) st.push(`background:${s.bg}`);
    if (s.bold) st.push("font-weight:700");
    if (s.dim) st.push("opacity:.65");
    if (s.italic) st.push("font-style:italic");
    if (s.underline) st.push("text-decoration:underline");
    if (st.length) el.style.cssText = st.join(";");
    return el;
  }

  function entryEl(e) {
    switch (e.kind) {
      case "text": return h("div", { class: "e-text", text: e.text });
      case "call": {
        const i = e.title.indexOf("(");
        return h("div", { class: "e-call" }, h("span", { class: "e-bullet", text: "●" }),
          h("b", { text: i > 0 ? e.title.slice(0, i) : e.title }), h("span", { class: "e-arg", text: i > 0 ? e.title.slice(i) : "" }));
      }
      case "result": {
        const rows = e.lines.length ? e.lines : ["(no output)"];
        return h("div", { class: "e-res" + (e.error ? " err" : "") },
          h("span", { class: "e-elbow", text: "⎿" }),
          h("div", { class: "e-lines" }, rows.map((l) => h("div", { text: l || " " })), e.more ? h("div", { class: "e-more", text: `… +${e.more} more lines` }) : null));
      }
      case "diff":
        return h("div", { class: "e-diff" }, h("div", { class: "e-diff-h", text: e.file }),
          e.lines.map((l) => h("div", { class: `d${l.op === "+" ? "add" : l.op === "-" ? "del" : "ctx"}` }, h("i", { text: l.op }), l.text || " ")),
          e.more ? h("div", { class: "e-more", text: `… +${e.more} more lines` }) : null);
      default: return h("div", { class: "e-raw", text: e.text });
    }
  }

  function makePane(id) {
    const t = thread(id);
    const p = {
      id, tab: null, n: 0, dropped: 0, ver: -1, tver: -1, termVer: -1, tfin: null, dispose: () => p.killTerm?.(),
      el: h("div", { class: "lm-pane" }),
      head: h("div", { class: "lm-ph" }),
      tabs: h("div", { class: "lm-ptabs" }),
      body: h("div", { class: "lm-pb" }),
      scroll: h("div", { class: "lm-scroll" }),
      todos: h("aside", { class: "lm-todos" }),
      foot: h("div", { class: "lm-foot" }),
      term: h("pre", { class: "lm-term" }),
      killTerm: null,
    };
    p.el.addEventListener("mousedown", () => activate(id));
    p.view = h("div", { class: "lm-tview" }, p.scroll, p.todos);
    p.el.append(p.head, p.body);
    p.t = t;
    return p;
  }

  function updatePane(p, active) {
    const j = S.jobs.get(p.id);
    const t = p.t;
    p.el.classList.toggle("on", active);
    p.el.style.setProperty("--lane", laneColor(j?.device_id));
    // Until the user picks a tab: a transcript when an adapter recognises the
    // output, otherwise the terminal.
    const want = p.userTab && (p.tab === "terminal" || t.A) ? p.tab : t.A ? "transcript" : "terminal";
    if (want !== p.tab) { p.killTerm?.(); p.killTerm = null; p.tab = want; p.mounted = null; p.n = 0; p.ver = -1; p.termVer = -1; p.body.replaceChildren(); }

    // header
    const a = j?.activity;
    const live = j && isLive(j);
    const status = j ? (live && a?.now && !a.done ? a.now : STATE_LABEL[j.state] ?? j.state) : "loading…";
    const tabBtn = (name, label) => h("button", { class: "lm-ptab" + (p.tab === name ? " on" : ""), onclick: (e) => { e.stopPropagation(); setTab(p, name); } }, label);
    memo(p.head, JSON.stringify([j?.state, j?.device_id, status, p.tab, !!t.A, tick2(), j?.spec?.name]), () => p.head.replaceChildren(
      h("span", { class: `lm-dot ${j ? stateClass(j.state) : "wait"}` }),
      h("b", { class: "lm-pt", text: j ? jobLabel(j) : p.id }),
      h("span", { class: "lm-pd", text: [j ? devName(j.device_id) : "", j?.started_ms ? shortMs((j.finished_ms ?? Date.now()) - j.started_ms) : ""].filter(Boolean).join(" · ") }),
      h("span", { class: "lm-ps", text: status }),
      h("span", { class: "lm-grow" }),
      ...(t.A ? [tabBtn("transcript", "Transcript")] : []), tabBtn("terminal", "Terminal")));

    if (p.tab === "transcript" && t.A) updateTranscript(p, j);
    else updateTerminal(p, j);
  }

  function setTab(p, tab) {
    if (p.tab === tab) return;
    p.killTerm?.();
    p.killTerm = null;
    p.userTab = true;
    p.tab = tab;
    p.n = 0; p.ver = -1; p.termVer = -1;
    p.body.replaceChildren();
    p.mounted = null;
    S.dirty = true;
    render();
  }

  function updateTranscript(p, j) {
    const t = p.t;
    if (p.mounted !== "transcript") {
      p.killTerm?.(); p.killTerm = null;
      p.body.replaceChildren(p.view, p.foot);
      p.scroll.replaceChildren();
      p.n = 0; p.dropped = 0;
      p.mounted = "transcript";
    }
    const tr = t.tr;
    if (tr.dropped() !== p.dropped) { p.dropped = tr.dropped(); p.scroll.replaceChildren(); p.n = 0; }
    const entries = tr.entries();
    if (p.n !== entries.length || p.tver !== tr.version) {
      const stick = p.scroll.scrollHeight - p.scroll.scrollTop - p.scroll.clientHeight < 40;
      if (p.n === 0 && p.dropped) p.scroll.append(h("div", { class: "e-more", text: `… earlier steps trimmed` }));
      if (entries.length) p.scroll.querySelector(".ph")?.remove();
      else if (!p.scroll.firstChild) p.scroll.append(h("div", { class: "e-raw ph", text: "Waiting for the agent…" }));
      for (let i = p.n; i < entries.length; i++) p.scroll.append(entryEl(entries[i]));
      p.n = entries.length;
      if (stick) p.scroll.scrollTop = p.scroll.scrollHeight;
      // todos
      const todos = tr.todos();
      p.todos.hidden = !todos.length;
      p.todos.replaceChildren(h("div", { class: "lm-h", text: "To do" }), ...todos.map((x) => h("div", { class: "td" + (x.done ? " done" : x.active ? " act" : "") }, h("i", { text: x.done ? "☑" : x.active ? "▸" : "☐" }), x.text)));
      p.tver = tr.version;
    }
    // footer: the final answer, or what it's doing now
    const r = tr.result();
    const a = j?.activity;
    let foot;
    if (r) {
      const bits = [r.turns ? `${r.turns} turns` : "", r.duration_ms ? shortMs(r.duration_ms) : "", money(r.cost_usd), a?.tokens ? `${shortCount(a.tokens)} tokens` : ""].filter(Boolean).join(" · ");
      foot = h("div", { class: "e-final" + (r.is_error ? " err" : "") }, h("b", { text: r.is_error ? "✗ Stopped with an error" : "✓ Done" }), h("span", { text: bits }));
    } else if (j && isLive(j)) {
      foot = h("div", { class: "e-live" }, h("span", { class: "spin" }), h("span", { text: a?.now && !a.done ? a.now : "Working…" }),
        a ? h("span", { class: "dim", text: [a.turns ? `${a.turns} turns` : "", a.tokens ? `${shortCount(a.tokens)} tokens` : "", money(a.cost_usd)].filter(Boolean).join(" · ") }) : null);
    } else if (j) foot = h("div", { class: "e-final" + (j.state === "succeeded" ? "" : " err") }, h("b", { text: STATE_LABEL[j.state] ?? j.state }), h("span", { text: j.error ?? "" }));
    p.foot.replaceChildren(...(foot ? [foot] : []));
  }

  function updateTerminal(p, j) {
    const t = p.t;
    const mount = j?.spec?.pty && (io.mountTerminal ?? globalThis.mitoMountTerminal);
    if (mount) {
      if (p.mounted !== "pty") {
        p.killTerm?.();
        p.body.replaceChildren();
        const host = h("div", { class: "lm-pty" });
        p.body.append(host);
        p.mounted = "pty";
        try { const d = mount(host, j, io); p.killTerm = typeof d === "function" ? d : null; } catch { p.mounted = null; }
        if (p.mounted === "pty") return;
      } else return;
    }
    if (p.mounted !== "terminal") {
      p.killTerm?.(); p.killTerm = null;
      p.body.replaceChildren(p.term);
      p.mounted = "terminal";
      p.termVer = -1;
    }
    if (p.termVer === t.ver) return;
    p.termVer = t.ver;
    const stick = p.term.scrollHeight - p.term.scrollTop - p.term.clientHeight < 40;
    let lines = ansiToSpans(t.term);
    if (lines.length > TERM_LINES) lines = lines.slice(-TERM_LINES);
    const frag = document.createDocumentFragment();
    if (!lines.length) frag.append(h("div", { class: "dim", text: "No output yet." }));
    for (const l of lines) { const row = document.createElement("div"); row.append(...l.map(spanEl)); if (!l.length) row.textContent = " "; frag.append(row); }
    p.term.replaceChildren(frag);
    if (stick) p.term.scrollTop = p.term.scrollHeight;
  }

  function renderPanes() {
    const ids = visibleIds();
    panesEl.className = `lm-panes s${S.split}`;
    if (!ids.length) {
      for (const p of S.panes.values()) p.dispose();
      S.panes.clear();
      panesEl.replaceChildren(h("div", { class: "lm-welcome" },
        h("div", { class: "lm-weave", "aria-hidden": "true" }, h("i"), h("i"), h("i"), h("i"), h("i")),
        h("b", { text: "Pick a thread to watch it work" }),
        h("span", { text: "Each agent is a thread. Threads hang from the agent that started them, and each device is a lane." })));
      return;
    }
    const els = [];
    for (const id of ids) {
      let p = S.panes.get(id);
      if (!p) { p = makePane(id); S.panes.set(id, p); }
      updatePane(p, id === S.active);
      els.push(p.el);
    }
    for (const [id, p] of S.panes) if (!ids.includes(id)) { p.dispose(); S.panes.delete(id); }
    if (panesEl.children.length !== els.length || els.some((e, i) => panesEl.children[i] !== e)) panesEl.replaceChildren(...els);
  }

  // ----- render loop --------------------------------------------------------------------------------

  let raf = 0;
  function schedule() {
    if (!raf && !S.dead) raf = requestAnimationFrame(() => { raf = 0; render(); });
  }

  function render() {
    if (S.dead) return;
    S.dirty = false;
    renderLanes();
    renderTree();
    renderStrip();
    renderPanes();
  }

  render();
  refresh();
  const timer = setInterval(refresh, POLL_MS);

  return function unmount() {
    S.dead = true;
    clearInterval(timer);
    if (raf) cancelAnimationFrame(raf);
    document.removeEventListener("keydown", onKey);
    unsub?.();
    for (const p of S.panes.values()) p.dispose();
    S.panes.clear();
    root.classList.remove("loom");
    root.replaceChildren();
  };
}
