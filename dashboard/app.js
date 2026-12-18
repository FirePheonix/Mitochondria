// Mitochondria dashboard: devices, jobs, live output. No build step, no framework;
// served by the coordinator. Talks to /api/* with the bearer token and keeps
// itself current from the /api/events WebSocket.

const $ = (s, r = document) => r.querySelector(s);

// Theme before first render: saved choice, else the system's. (Lives here, not
// inline in index.html, so the page can run under script-src 'self'.)
(function () {
  const t = localStorage.getItem("mito-theme");
  const dark = t === "dark" || (t !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
})();

// ---------- icons (24px stroke set) ----------
const ICONS = {
  server: '<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/>',
  laptop: '<rect x="4" y="5" width="16" height="11" rx="1.5"/><path d="M2 19h20"/>',
  phone: '<rect x="7" y="2.5" width="10" height="19" rx="2.2"/><path d="M11 18.5h2"/>',
  monitor: '<rect x="3" y="4" width="18" height="12" rx="1.5"/><path d="M8 20h8M12 16v4"/>',
  apple: '<path d="M12 7c1-2.5 3-3 4-3 .2 1.6-.9 3.4-2.6 3.6M16.5 13.5c0 2.6 2.2 3.5 2.2 3.5-.7 2-2 4-3.4 4-1.3 0-1.7-.8-3.3-.8s-2 .8-3.3.8c-1.4 0-3.6-3.6-3.6-7 0-3.1 2-4.8 3.9-4.8 1.3 0 2.3.9 3 .9.7 0 2-1 3.6-.9 1.4.1 2.5.7 3.1 1.6-1.4.8-2.2 2-2.2 3.7z"/>',
  devices: '<rect x="2" y="5" width="13" height="10" rx="1.5"/><path d="M1 18h15"/><rect x="17" y="8" width="6" height="12" rx="1.5"/>',
  jobs: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  loom: '<path d="M5 4v16M10 4v16M15 4v16M20 4v16"/><path d="M2 8h6.5a2 2 0 0 1 2 2 2 2 0 0 0 2 2H22M2 16h4.5a2 2 0 0 0 2-2 2 2 0 0 1 2-2" opacity=".7"/>',
  run: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  queue: '<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8.5 12.5 2.3 2.3 4.7-5"/>',
  alert: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5h.01"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  xcircle: '<circle cx="12" cy="12" r="9"/><path d="m9 9 6 6M15 9l-6 6"/>',
  loader: '<path d="M12 3a9 9 0 1 0 9 9"/>',
  pause: '<circle cx="12" cy="12" r="9"/><path d="M10 9v6M14 9v6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  unplug: '<path d="m19 5 3-3M2 22l3-3M6.3 20.3a2.4 2.4 0 0 0 3.4 0L12 18l-6-6-2.3 2.3a2.4 2.4 0 0 0 0 3.4zM7.5 13.5 10 11M10.5 16.5 13 14M12 6l6 6 2.3-2.3a2.4 2.4 0 0 0 0-3.4l-2.6-2.6a2.4 2.4 0 0 0-3.4 0z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  edit: '<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  terminal: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 9 3 3-3 3M13 15h4"/>',
  bot: '<rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 4v4M9 13h.01M15 13h.01M2 14v2M22 14v2"/>',
  battery: '<rect x="2" y="7" width="17" height="10" rx="2"/><path d="M22 11v2"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l3 3"/>',
  rerun: '<path d="M3 12a9 9 0 0 1 15.5-6.2L21 8M21 3v5h-5M21 12a9 9 0 0 1-15.5 6.2L3 16M3 21v-5h5"/>',
};
const icon = (n, cls = "") => `<svg class="ic ${cls}" viewBox="0 0 24 24">${ICONS[n] || ""}</svg>`;
document.querySelectorAll("[data-icon]").forEach((el) => (el.innerHTML = icon(el.dataset.icon)));

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// ---------- state ----------
const S = {
  token: null,
  devices: new Map(),
  jobs: new Map(),
  view: "devices", // devices | jobs
  filter: "all", // for jobs: all | running | queued | done | failed
  sel: null, // {kind: "device"|"job", id}
  q: "",
  logs: new Map(), // jobId -> {chunks, last}
  changes: new Map(), // jobId -> {stat, patch, base64} or {error}
  devHist: new Map(), // deviceId -> [{cpu, free}]
  memHist: [],
  online: false,
};

// ---------- formatting ----------
const gb = (v) => { const mb = Number(v) || 0; return mb >= 1024 ? (mb / 1024).toFixed(1) + " GB" : Math.round(mb) + " MB"; };
const gbn = (mb) => ((Number(mb) || 0) / 1024).toFixed(1);
function dur(ms) {
  if (ms == null || ms < 0) return "";
  const s = Math.round(ms / 1000);
  if (s < 60) return s + "s";
  const m = Math.floor(s / 60);
  if (m < 60) return m + "m " + (s % 60) + "s";
  return Math.floor(m / 60) + "h " + (m % 60) + "m";
}
function ago(ts) {
  if (!ts) return "";
  const d = Date.now() - ts;
  if (d < 45_000) return "just now";
  if (d < 3_600_000) return Math.round(d / 60_000) + "m ago";
  const t = new Date(ts);
  if (d < 86_400_000) return t.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (d < 2 * 86_400_000) return "Yesterday";
  return t.toLocaleDateString([], { month: "short", day: "numeric" });
}
const when = (ts) => (ts ? new Date(ts).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit" }) : "–");

// ---------- API ----------
async function api(path, opts = {}) {
  const r = await fetch(path, {
    ...opts,
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + S.token, ...(opts.headers || {}) },
  });
  const text = await r.text();
  const body = text ? JSON.parse(text) : null;
  if (r.status === 401) {
    logout("That token was not accepted.");
    throw new Error("unauthorized");
  }
  if (!r.ok) throw new Error((body && body.error) || r.statusText);
  return body;
}

function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (t.hidden = true), 2600);
}

// ---------- domain helpers ----------
const deviceName = (id) => S.devices.get(id)?.info.name || id || "–";
function devState(d) {
  if (!d.online) return "offline";
  if (d.draining) return "draining";
  if (!d.resources.accepting) return "paused";
  return "online";
}
function platformIcon(p) {
  return { android: "phone", macos: "apple", windows: "laptop", linux: "server" }[p] || "monitor";
}
const ACTIVE = new Set(["assigned", "running", "paused", "orphaned"]);
const FAILED = new Set(["failed", "timed_out", "memory_exceeded", "cancelled"]);
function jobGroup(j) {
  if (ACTIVE.has(j.state)) return "running";
  if (j.state === "queued") return "queued";
  if (j.state === "succeeded") return "done";
  return "failed";
}
function jobTitle(j) {
  const k = j.spec.kind;
  if (k.type === "agent") return k.prompt;
  if (k.type === "shell") return k.script;
  return [k.program.split(/[\\/]/).pop(), ...(k.args || [])].join(" ");
}
function jobBadge(j) {
  const k = j.spec.kind;
  return k.type === "agent" ? k.agent : k.type === "shell" ? "shell" : "cmd";
}
function jobStatus(j) {
  switch (j.state) {
    case "running": return ["blue spin", "loader"];
    case "assigned": return ["blue spin", "loader"];
    case "orphaned": return ["amber", "unplug"];
    case "paused": return ["amber", "clock"];
    case "queued": return ["grey", "clock"];
    case "succeeded": return ["green", "check"];
    case "cancelled": return ["grey", "xcircle"];
    default: return ["red", "alert"];
  }
}
const stateLabel = (s) => ({ timed_out: "Timed out", memory_exceeded: "Over memory limit" })[s] || s[0].toUpperCase() + s.slice(1);

// ---------- rendering ----------
let raf = 0;
function schedule() {
  if (!raf) raf = requestAnimationFrame(() => { raf = 0; render(); });
}

function sparkPath(vals, w, h, max) {
  if (vals.length < 2) return ["", ""];
  const m = max || Math.max(...vals, 1);
  const pts = vals.map((v, i) => [(i / (vals.length - 1)) * w, h - 2 - (Math.max(0, v) / m) * (h - 4)]);
  const line = "M" + pts.map((p) => p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" L");
  return [line, line + ` L${w} ${h} L0 ${h} Z`];
}

function renderNav() {
  const jobs = [...S.jobs.values()];
  const count = (g) => jobs.filter((j) => jobGroup(j) === g).length;
  const devs = [...S.devices.values()];
  const online = devs.filter((d) => d.online).length;
  const activeKey = S.view === "loom" ? "loom" : S.view === "devices" ? (S.sel?.kind === "device" ? "" : "devices") : S.filter === "all" ? "jobs" : "jobs:" + S.filter;
  const item = (key, ic, label, n, live) =>
    `<button class="nav-item ${key === activeKey ? "on" : ""}" data-nav="${key}">
      <span class="ni-icon">${icon(ic)}</span><span class="ni-label">${label}</span>${live ? '<span class="ni-live"></span>' : ""}<span class="ni-count">${n}</span></button>`;
  const agentsLive = jobs.filter((j) => j.spec?.kind?.type === "agent" && ["running", "assigned"].includes(j.state)).length;
  let h = item("loom", "loom", "Loom", agentsLive || "", agentsLive > 0);
  h += item("devices", "devices", "Devices", online + "/" + devs.length);
  h += item("jobs", "jobs", "All jobs", jobs.length);
  h += item("jobs:running", "run", "Running", count("running"), count("running") > 0);
  h += item("jobs:queued", "queue", "Queued", count("queued"));
  h += item("jobs:done", "check", "Succeeded", count("done"));
  h += item("jobs:failed", "alert", "Failed", count("failed"));
  h += `<div class="nav-sec">Devices</div>`;
  for (const d of sortedDevices()) {
    const st = devState(d);
    const on = S.sel?.kind === "device" && S.sel.id === d.info.device_id ? "on" : "";
    h += `<button class="nav-item ${on}" data-device="${esc(d.info.device_id)}">
      <span class="ni-icon"><span class="dot ${st === "online" ? "on" : st === "paused" ? "paused" : st === "draining" ? "drain" : ""}"></span></span>
      <span class="ni-label">${esc(d.info.name)}</span><span class="ni-count">${esc(d.running_jobs.length || "")}</span></button>`;
  }
  $("#nav").innerHTML = h;
}

function sortedDevices() {
  const order = { online: 0, paused: 1, draining: 2, offline: 3 };
  return [...S.devices.values()].sort((a, b) => order[devState(a)] - order[devState(b)] || a.info.name.localeCompare(b.info.name));
}

function renderCluster() {
  const on = [...S.devices.values()].filter((d) => d.online);
  const free = on.reduce((a, d) => a + d.resources.mem_available_mb, 0);
  const total = on.reduce((a, d) => a + d.resources.mem_total_mb, 0);
  const reserved = on.reduce((a, d) => a + d.reserved_mb, 0);
  $("#mem-free").textContent = gbn(free);
  const [line, fill] = sparkPath(S.memHist, 200, 34, Math.max(total, 1));
  $("#mem-graph").innerHTML = `<path class="spark-fill" d="${fill}"/><path class="spark-line" d="${line}"/>`;
  $("#mem-foot").textContent = `${on.length} online · ${gb(total)} total · ${gb(reserved)} reserved`;
  const pill = $("#conn-pill");
  pill.className = "limit " + (S.online ? "live" : "down");
  pill.textContent = S.online ? "Live" : "Offline";
}

function matches(text) {
  return !S.q || text.toLowerCase().includes(S.q.toLowerCase());
}

function renderDevices() {
  const groups = [
    ["online", "Online", "check", "green"],
    ["paused", "Paused", "pause", "amber"],
    ["draining", "Draining", "pause", "violet"],
    ["offline", "Offline", "unplug", "grey"],
  ];
  const devs = sortedDevices().filter((d) => matches(`${d.info.name} ${d.info.platform} ${d.info.agents.map((a) => a.kind).join(" ")} ${d.info.tags.join(" ")}`));
  if (!S.devices.size) return emptyDevices();
  let h = "";
  for (const [key, label, ic, color] of groups) {
    const list = devs.filter((d) => devState(d) === key);
    if (!list.length) continue;
    const free = list.reduce((a, d) => a + (d.online ? d.schedulable_mb : 0), 0);
    h += `<div class="ghead"><span class="st ${color}">${icon(ic)}</span>${label}<span class="gc">${list.length}</span>${key === "online" ? `<span class="gr">${gb(free)} schedulable</span>` : ""}</div>`;
    for (const d of list) h += deviceRow(d);
  }
  return h || `<div class="empty"><p>No devices match “${esc(S.q)}”.</p></div>`;
}

function deviceRow(d) {
  const r = d.resources, st = devState(d);
  const sel = S.sel?.kind === "device" && S.sel.id === d.info.device_id ? "sel" : "";
  const used = Math.max(0, r.mem_total_mb - r.mem_available_mb);
  const pct = (v) => (r.mem_total_mb ? Math.min(100, (v / r.mem_total_mb) * 100) : 0);
  const resv = Math.min(d.reserved_mb, r.mem_available_mb);
  const color = { online: "green", paused: "amber", draining: "violet", offline: "grey" }[st];
  const agents = d.info.agents.map((a) => a.kind).join(", ");
  let sub = "";
  if (st === "paused") sub = `<span class="r-warn">${esc(r.not_accepting_reason || "paused")}</span>`;
  else if (st === "offline") sub = `<span class="r-sub">last seen ${ago(d.last_seen_ms)}</span>`;
  else if (agents) sub = `<span class="r-sub m-wide">${esc(agents)}</span>`;
  const battery = `<span class="w36 m-mid">${r.battery ? Math.round(r.battery.percent) + "%" + (r.battery.charging ? "+" : "") : ""}</span>`;
  return `<div class="row ${sel}" data-device="${esc(d.info.device_id)}">
    <span class="st ${color}">${icon(platformIcon(d.info.platform))}</span>
    <div class="r-main"><span class="r-name">${esc(d.info.name)}</span><span class="r-ext">${esc(d.info.platform)}</span>${sub}</div>
    <div class="r-meta">${d.online ? `
      <span class="mem m-wide" title="in use · reserved by jobs · free"><i class="used" style="width:${pct(used)}%"></i><i class="resv" style="width:${pct(resv)}%"></i></span>
      <span class="w96 strong">${gbn(r.mem_available_mb)} / ${gbn(r.mem_total_mb)} GB</span>
      <span class="w52 m-mid">${Math.round(r.cpu_usage)}% cpu</span>
      <span class="w52">${esc(d.running_jobs.length)} job${d.running_jobs.length === 1 ? "" : "s"}</span>${battery}` : `<span class="faint">${gb(r.mem_total_mb || 0)}</span><span class="w36"></span>`}
    </div></div>`;
}

function emptyDevices() {
  return `<div class="empty"><div><div class="ic-big">${icon("devices")}</div>
    <h3>No devices yet</h3><p>Start a worker on any laptop, desktop or Android phone (in Termux) and it will appear here.</p>
    <button class="btn primary small" data-action="pair">${icon("link")} Add a device</button></div></div>`;
}

function renderJobs() {
  const all = [...S.jobs.values()].filter((j) => S.filter === "all" || jobGroup(j) === S.filter)
    .filter((j) => matches(`${jobTitle(j)} ${jobBadge(j)} ${deviceName(j.device_id)} ${j.state} ${j.id}`));
  if (!S.jobs.size) {
    return `<div class="empty"><div><div class="ic-big">${icon("terminal")}</div><h3>No jobs yet</h3>
      <p>Run a command or a coding agent and Mitochondria places it on the device with the most room.</p>
      <button class="btn primary small" data-action="new">${icon("plus")} New job</button></div></div>`;
  }
  const groups = [
    ["running", "Running", "loader", "blue"],
    ["queued", "Queued", "clock", "grey"],
    ["failed", "Failed", "alert", "red"],
    ["done", "Succeeded", "check", "green"],
  ];
  let h = "";
  for (const [key, label, ic, color] of groups) {
    const list = all.filter((j) => jobGroup(j) === key).sort((a, b) => b.created_ms - a.created_ms);
    if (!list.length) continue;
    const mem = key === "running" ? `<span class="gr">${gb(list.reduce((a, j) => a + j.spec.resources.mem_mb, 0))} reserved</span>` : "";
    h += `<div class="ghead"><span class="st ${color}">${icon(ic)}</span>${label}<span class="gc">${list.length}</span>${mem}</div>`;
    for (const j of list.slice(0, 300)) h += jobRow(j);
  }
  return h || `<div class="empty"><p>No jobs match.</p></div>`;
}

function jobRow(j) {
  const [cls, ic] = jobStatus(j);
  const sel = S.sel?.kind === "job" && S.sel.id === j.id ? "sel" : "";
  let sub;
  if (j.state === "queued" || j.state === "orphaned") sub = `<span class="r-warn">${esc(j.pending_reason || "")}</span>`;
  else if (FAILED.has(j.state) && j.state !== "cancelled") sub = `<span class="r-err">${esc(j.error || stateLabel(j.state))}</span>`;
  else sub = `<span class="r-sub m-wide">${esc(deviceName(j.device_id))}</span>`;
  const running = ACTIVE.has(j.state);
  const time = running ? dur(Date.now() - (j.started_ms || j.created_ms)) : j.finished_ms ? dur(j.finished_ms - (j.started_ms || j.created_ms)) : "";
  return `<div class="row ${sel}" data-job="${esc(j.id)}">
    <span class="st ${cls}">${icon(ic)}</span>
    <div class="r-main"><span class="r-name">${esc(j.spec.name && j.spec.kind.type !== "agent" ? j.spec.name : jobTitle(j))}</span><span class="r-ext">${esc(jobBadge(j))}</span>${sub}</div>
    <div class="r-meta">
      <span class="m-mid">${gb(j.spec.resources.mem_mb)}</span>
      ${j.attempt > 1 ? `<span class="m-mid">try ${esc(j.attempt)}</span>` : ""}
      <span class="w52 ${running ? "strong" : ""}">${time}</span>
      <span class="w72 faint">${ago(j.created_ms)}</span>
    </div></div>`;
}

// ---------- memory: where it goes, and who may change it ----------
const MB = window.MitoMemoryBar;
function memorySection(d) {
  if (!MB || !d.online) return "";
  const jobs = d.running_jobs.map((id) => S.jobs.get(id)).filter(Boolean);
  const segs = MB.segments(d, jobs);
  // The signature makes the detail re-render when the numbers move.
  const sig = segs.map((x) => Math.round(x.mb)).join(",") + (segs.over ? "!" : "");
  const lines = jobs.filter((j) => j.mem_now_mb != null).map((j) => `<div class="mb-job"><b>${esc(MB.jobLabel(j))}</b><span>${esc(MB.jobLine(j))}</span></div>`).join("");
  const max = Math.max(512, d.resources.mem_total_mb);
  const cur = d.resources.share?.mem_mb;
  const v = cur ?? max;
  const slider = d.info.remote_share === false
    ? `<div class="mb-note">This device doesn't allow changes from other devices.</div>`
    : `<div class="d-label" style="margin-top:14px"><span>Memory for Mitochondria</span><span id="mb-val">${cur == null ? "No limit" : gb(cur)} of ${gb(max)}</span></div>
       <input type="range" id="mb-slider" data-remote-mem="${esc(d.info.device_id)}" min="512" max="${max}" step="256" value="${v}" style="width:100%">
       <div class="mb-note">Running work is never stopped by lowering this; new work waits.</div>`;
  return `<div class="d-sec"><div class="d-label"><span>Where memory goes</span><span></span></div>
    <div data-mbar="${esc(d.info.device_id)}" data-sig="${sig}"></div>${lines}${slider}</div>`;
}
function paintBars() {
  document.querySelectorAll("[data-mbar]").forEach((el) => {
    const d = S.devices.get(el.dataset.mbar);
    if (!d || !MB) return;
    MB.renderMemoryBar(el, MB.segments(d, d.running_jobs.map((id) => S.jobs.get(id)).filter(Boolean)), { device: d });
  });
  const r = $("#mb-slider");
  if (r) {
    const max = Number(r.max);
    r.oninput = () => { $("#mb-val").textContent = `${Number(r.value) >= max ? "No limit" : gb(r.value)} of ${gb(max)}`; };
    r.onchange = async () => {
      const d = S.devices.get(r.dataset.remoteMem);
      const v = Number(r.value);
      try {
        await api(`/api/devices/${encodeURIComponent(r.dataset.remoteMem)}/share`, { method: "PUT", body: JSON.stringify({ ...(d?.resources.share || {}), mem_mb: v >= max ? null : v }) });
        toast("Memory limit sent");
      } catch (err) { if (err.message !== "unauthorized") toast(err.message); }
    };
  }
}

let lastDetail = "";
function renderDetail() {
  const el = $("#detail");
  if (!S.sel) { el.hidden = true; lastDetail = ""; return; }
  const html = S.sel.kind === "device" ? deviceDetail(S.devices.get(S.sel.id)) : jobDetail(S.jobs.get(S.sel.id));
  if (html == null) { S.sel = null; el.hidden = true; return; }
  el.hidden = false;
  if (html === lastDetail) return;
  // Don't rebuild the panel under a slider that is being dragged.
  if (document.activeElement?.id === "mb-slider") return;
  const term = $("#term");
  const keep = term ? { top: term.scrollTop, stick: term.scrollHeight - term.scrollTop - term.clientHeight < 24 } : null;
  el.innerHTML = html;
  lastDetail = html;
  if (S.sel.kind === "job") fillTerm(S.sel.id, keep);
  paintBars();
}

function deviceDetail(d) {
  if (!d) return null;
  const r = d.resources, st = devState(d);
  const used = Math.max(0, r.mem_total_mb - r.mem_available_mb);
  const resv = Math.min(d.reserved_mb, r.mem_available_mb);
  const pct = (v) => (r.mem_total_mb ? (v / r.mem_total_mb) * 100 : 0);
  const hist = S.devHist.get(d.info.device_id) || [];
  const [cl, cf] = sparkPath(hist.map((x) => x.cpu), 300, 70, 100);
  const jobs = d.running_jobs.map((id) => S.jobs.get(id)).filter(Boolean);
  return `<div class="d-scroll">
    <div class="d-head"><span class="big-ic">${icon(platformIcon(d.info.platform))}</span>
      <div style="flex:1;min-width:0"><div class="d-title">${esc(d.info.name)}</div>
      <div class="d-sub"><span class="dot ${st === "online" ? "on" : st === "paused" ? "paused" : st === "draining" ? "drain" : ""}"></span>${stateLabel(st)}<span class="sep"></span>${esc(d.info.platform)}<span class="sep"></span>${esc(d.info.arch)}</div></div>
      <button class="sq-btn" data-action="close">${icon("x")}</button></div>
    ${st === "paused" ? `<div class="r-warn" style="white-space:normal">Not taking new work: ${esc(r.not_accepting_reason || "")}</div>` : ""}
    <div class="d-sec"><div class="d-label"><span>Memory</span><span>${gb(r.mem_available_mb)} free of ${gb(r.mem_total_mb)}</span></div>
      <div class="bar"><i style="width:${pct(used)}%;background:color-mix(in srgb,var(--text) 28%,transparent)"></i><i style="width:${pct(resv)}%;background:var(--accent)"></i></div>
      <div class="legend"><span><b style="background:color-mix(in srgb,var(--text) 28%,transparent)"></b>In use ${gb(used)}</span><span><b style="background:var(--accent)"></b>Reserved by jobs ${gb(d.reserved_mb)}</span><span><b style="background:var(--track)"></b>Schedulable ${gb(d.schedulable_mb)}</span></div></div>
    ${memorySection(d)}
    <div class="d-sec"><div class="d-label"><span>CPU</span><span>${Math.round(r.cpu_usage)}% of ${esc(r.cpu_cores)} cores</span></div>
      <svg class="graph" viewBox="0 0 300 70" preserveAspectRatio="none"><line class="grid" x1="0" x2="300" y1="35" y2="35"/><path class="spark-fill" d="${cf}"/><path class="spark-line" d="${cl}"/></svg></div>
    ${d.info.agents.length ? `<div class="d-sec"><div class="d-label"><span>Agents</span><span>${d.info.agents.length}</span></div><div class="chips">${d.info.agents.map((a) => `<span class="chip" title="${esc(a.path)}"><i></i>${esc(a.kind)}</span>`).join("")}</div></div>` : ""}
    ${jobs.length ? `<div class="d-sec"><div class="d-label"><span>Running here</span><span>${jobs.length}</span></div>${jobs.map((j) => `<div class="row" data-job="${esc(j.id)}" style="padding:0;height:34px"><span class="st blue spin">${icon("loader")}</span><div class="r-main"><span class="r-name">${esc(jobTitle(j))}</span></div><div class="r-meta">${j.mem_now_mb != null && MB ? esc(MB.jobLine(j)) : gb(j.spec.resources.mem_mb)}</div></div>`).join("")}</div>` : ""}
    <div class="d-sec"><div class="d-label"><span>Details</span></div><div class="kv">
      <div>OS</div><div>${esc(d.info.os_version || "–")}</div>
      <div>Kept free</div><div>${gb(d.info.reserve_mb)} for the device itself</div>
      <div>Job slots</div><div>${esc(d.running_jobs.length)} of ${esc(d.info.max_concurrent_jobs)}</div>
      <div>Disk free</div><div>${r.disk_total_mb ? gb(r.disk_available_mb) + " of " + gb(r.disk_total_mb) : "–"}</div>
      <div>Battery</div><div>${r.battery ? Math.round(r.battery.percent) + "%" + (r.battery.charging ? ", charging" : "") : "–"}</div>
      <div>Backends</div><div>${esc(d.info.backends.join(", "))}</div>
      <div>Tags</div><div>${esc(d.info.tags.join(", ") || "–")}</div>
      <div>Worker</div><div>v${esc(d.info.worker_version)}</div>
      <div>Last seen</div><div>${d.online ? "now" : when(d.last_seen_ms)}</div>
      <div>Device id</div><div class="mono">${esc(d.info.device_id)}</div>
    </div></div></div>
    <div class="d-foot">
      <button class="btn" data-action="drain" ${d.online ? "" : "disabled"}>${d.draining ? "Resume" : "Drain"}</button>
      <button class="btn" data-action="clean" ${d.online ? "" : "disabled"}>Clear cache</button>
      <button class="btn primary" data-action="new-here" ${st === "online" ? "" : "disabled"}>Run here</button>
    </div>`;
}

function jobDetail(j) {
  if (!j) return null;
  const [cls, ic] = jobStatus(j);
  const k = j.spec.kind;
  const ws = j.spec.workspace;
  const running = ACTIVE.has(j.state);
  const live = running ? dur(Date.now() - (j.started_ms || j.created_ms)) : j.finished_ms ? dur(j.finished_ms - (j.started_ms || j.created_ms)) : "–";
  return `<div class="d-scroll">
    <div class="d-head"><span class="st ${cls}" style="width:26px;height:26px">${icon(ic)}</span>
      <div style="flex:1;min-width:0"><div class="d-title">${esc(jobTitle(j))}</div>
      <div class="d-sub">${esc(stateLabel(j.state))}<span class="sep"></span>${esc(jobBadge(j))}<span class="sep"></span>${esc(deviceName(j.device_id))}${j.attempt > 1 ? `<span class="sep"></span>attempt ${esc(j.attempt)}` : ""}</div></div>
      <button class="sq-btn" data-action="close">${icon("x")}</button></div>
    ${j.pending_reason ? `<div class="r-warn" style="white-space:normal">${esc(j.pending_reason)}</div>` : ""}
    ${j.error ? `<div class="r-err" style="white-space:normal">${esc(j.error)}</div>` : ""}
    <div class="d-sec"><div class="d-label"><span>Output</span><span>${running ? "live" : ""}</span></div><pre class="term" id="term"></pre></div>
    ${j.changes ? changesSection(j) : ""}
    <div class="d-sec"><div class="d-label"><span>Details</span></div><div class="kv">
      <div>Job id</div><div class="mono">${esc(j.id)}</div>
      <div>Device</div><div>${esc(deviceName(j.device_id))}</div>
      <div>Reserved</div><div>${gb(j.spec.resources.mem_mb)}, ${esc(j.spec.resources.cpu)} cpu</div>
      ${j.mem_now_mb != null ? `<div>Memory now</div><div>${gb(j.mem_now_mb)}</div>` : ""}
      <div>Peak memory</div><div>${j.peak_mem_mb != null ? gb(j.peak_mem_mb) : "–"}</div>
      <div>Exit code</div><div>${esc(j.exit_code ?? "–")}</div>
      <div>Duration</div><div>${live}</div>
      <div>Created</div><div>${when(j.created_ms)}</div>
      <div>Workspace</div><div>${esc(ws.type === "git" ? ws.url : ws.type === "path" ? ws.path : "isolated")}</div>
      <div>Limits</div><div>${esc([j.spec.limits.timeout_secs ? j.spec.limits.timeout_secs + "s timeout" : "", j.spec.limits.max_mem_mb ? gb(j.spec.limits.max_mem_mb) + " max" : ""].filter(Boolean).join(", ") || "–")}</div>
      ${k.type === "agent" ? `<div>Agent</div><div>${esc(k.agent)} ${esc((k.args || []).join(" "))}</div>` : ""}
    </div></div></div>
    <div class="d-foot">
      <button class="btn" data-action="rerun">${icon("rerun")} Run again</button>
      ${j.state === "paused" ? `<button class="btn" data-action="resume">Resume</button>` : `<button class="btn" data-action="pause" ${j.state === "running" ? "" : "disabled"}>Pause</button>`}
      <button class="btn danger" data-action="cancel" ${j.state === "queued" || running ? "" : "disabled"}>Cancel</button>
    </div>`;
}

function changeSummary(c) {
  if (!c.files) return "no files changed";
  return `${c.files} file${c.files === 1 ? "" : "s"} changed, +${c.insertions} -${c.deletions}`;
}

// What a job changed in its git workspace, with the command that applies it.
function changesSection(j) {
  const c = j.changes;
  let body;
  if (!c.files) body = `<span class="sys">This job changed no files.</span>`;
  else {
    const e = S.changes.get(j.id);
    if (!e) { loadChanges(j.id); body = `<span class="sys">Loading…</span>`; }
    else if (e.error) body = `<span class="err">${esc(e.error)}</span>`;
    else if (c.too_large || e.base64) body = esc(e.stat) + `<span class="sys">${c.too_large ? "The patch was too large to keep." : "Binary patch: use mito diff."}</span>`;
    else body = diffHtml(e.patch);
  }
  const apply = c.files && !c.too_large ? `<div class="d-label" style="margin-top:8px"><span class="mono">mito apply ${esc(j.id)}</span></div>` : "";
  return `<div class="d-sec"><div class="d-label"><span>Changes</span><span>${esc(changeSummary(c))}</span></div><pre class="term diff">${body}</pre>${apply}</div>`;
}

function diffHtml(patch) {
  const lines = patch.split("\n");
  const shown = lines.slice(0, 3000).map((l) => {
    const cls = l.startsWith("+++") || l.startsWith("---") || l.startsWith("diff ") || l.startsWith("index ") ? "sys"
      : l.startsWith("@@") ? "hunk" : l.startsWith("+") ? "add" : l.startsWith("-") ? "del" : "";
    return cls ? `<span class="${cls}">${esc(l)}</span>` : esc(l);
  });
  return shown.join("\n") + (lines.length > 3000 ? `\n<span class="sys">… ${lines.length - 3000} more lines (mito diff)</span>` : "");
}

async function loadChanges(id) {
  if (S.changes.has(id)) return;
  S.changes.set(id, null);
  let e;
  try { e = await api(`/api/jobs/${encodeURIComponent(id)}/changes`); }
  catch (err) { e = { error: String(err.message || err) }; }
  S.changes.set(id, e);
  if (S.sel?.kind === "job" && S.sel.id === id) renderDetail();
}

async function loadLogs(id) {
  if (S.logs.has(id)) return;
  const entry = { chunks: [], last: -1 };
  S.logs.set(id, entry);
  try {
    for (;;) {
      const page = await api(`/api/jobs/${encodeURIComponent(id)}/logs?limit=5000${entry.last >= 0 ? "&after=" + entry.last : ""}`);
      for (const c of page) if (c.seq > entry.last) { entry.chunks.push(c); entry.last = c.seq; }
      if (page.length < 5000) break;
    }
  } catch { /* shown as empty */ }
  if (S.sel?.kind === "job" && S.sel.id === id) fillTerm(id, { stick: true });
}

function chunkHtml(c) {
  const cls = c.stream === "stderr" ? "err" : c.stream === "system" ? "sys" : "";
  return cls ? `<span class="${cls}">${esc(c.data)}</span>` : esc(c.data);
}

function fillTerm(id, keep) {
  const term = $("#term");
  if (!term) return;
  const entry = S.logs.get(id);
  const chunks = entry ? entry.chunks.slice(-3000) : [];
  term.innerHTML = chunks.length ? chunks.map(chunkHtml).join("") : `<span class="sys">${entry ? "No output yet." : "Loading…"}</span>`;
  if (!keep || keep.stick) term.scrollTop = term.scrollHeight;
  else term.scrollTop = keep.top;
}

function appendLog(jobId, chunk) {
  const entry = S.logs.get(jobId);
  if (!entry || chunk.seq <= entry.last) return;
  entry.chunks.push(chunk);
  entry.last = chunk.seq;
  if (entry.chunks.length > 20000) entry.chunks.splice(0, 5000);
  if (S.sel?.kind === "job" && S.sel.id === jobId) {
    const term = $("#term");
    if (!term) return;
    const stick = term.scrollHeight - term.scrollTop - term.clientHeight < 24;
    if (term.firstChild?.className === "sys" && entry.chunks.length === 1) term.innerHTML = "";
    term.insertAdjacentHTML("beforeend", chunkHtml(chunk));
    if (stick) term.scrollTop = term.scrollHeight;
  }
}

// Loom is the shared view (/shared/loom.js, also used by the desktop app). It
// owns #list while shown and polls through the same token-authenticated api().
let unmountLoom = null;
let loomLoading = false;
const eventListeners = new Set();
async function showLoom() {
  if (unmountLoom || loomLoading) return;
  loomLoading = true;
  try {
    const [{ mountLoom }, { mountTerminal }] = await Promise.all([import("/shared/loom.js"), import("/shared/terminal.js")]);
    if (S.view !== "loom") return;
    const list = $("#list");
    list.innerHTML = "";
    list.classList.add("flush");
    const getJson = (path) => api(path);
    const postJson = (path, body) => api(path, { method: "POST", body: JSON.stringify(body) });
    const onEvent = (cb) => { eventListeners.add(cb); return () => eventListeners.delete(cb); };
    unmountLoom = mountLoom(list, {
      getJson,
      onEvent,
      mountTerminal: (el, job) => mountTerminal(el, { jobId: job.id, io: { getJson, postJson, onEvent } }),
    });
  } catch (e) { toast(e.message); } finally { loomLoading = false; }
}
function hideLoom() {
  if (!unmountLoom) return;
  unmountLoom();
  unmountLoom = null;
  $("#list").classList.remove("flush");
}

function render() {
  renderNav();
  renderCluster();
  if (S.view === "loom") {
    $("#h-title").textContent = "Loom";
    $("#h-icon").innerHTML = icon("loom");
    $("#h-count").textContent = "";
    $("#h-actions").innerHTML = `<button class="ghost-btn" data-action="new">${icon("plus")} New job</button>`;
    $("#detail").hidden = true;
    return void showLoom();
  }
  hideLoom();
  const jobsView = S.view === "jobs";
  const titles = { all: "All jobs", running: "Running", queued: "Queued", done: "Succeeded", failed: "Failed" };
  $("#h-title").textContent = jobsView ? titles[S.filter] : "Devices";
  $("#h-icon").innerHTML = icon(jobsView ? "jobs" : "devices");
  $("#h-count").textContent = jobsView ? [...S.jobs.values()].filter((j) => S.filter === "all" || jobGroup(j) === S.filter).length : S.devices.size;
  $("#h-actions").innerHTML = jobsView
    ? `<button class="ghost-btn" data-action="new">${icon("plus")} New job</button>`
    : `<button class="ghost-btn" data-action="pair">${icon("link")} Add device</button><button class="ghost-btn" data-action="new">${icon("plus")} New job</button>`;
  const list = $("#list");
  const top = list.scrollTop;
  list.innerHTML = jobsView ? renderJobs() : renderDevices();
  list.scrollTop = top;
  renderDetail();
}

// ---------- dialogs ----------
function openDialog(html) {
  $("#dialog").innerHTML = html;
  $("#dialog").hidden = $("#scrim").hidden = false;
  setTimeout(() => $("#dialog [autofocus]")?.focus(), 0);
}
function closeDialog() {
  $("#dialog").hidden = $("#scrim").hidden = true;
}

function newJobDialog(deviceId) {
  const online = sortedDevices().filter((d) => devState(d) === "online");
  const agents = [...new Set(online.flatMap((d) => d.info.agents.map((a) => a.kind)))].sort();
  let mode = agents.length ? "agent" : "shell";
  const draw = () => {
    openDialog(`<h2>New job</h2><p class="lede">Mitochondria places it on the device with the most free memory, unless you pick one.</p>
      <div class="seg"><button data-mode="agent" class="${mode === "agent" ? "on" : ""}">Coding agent</button><button data-mode="shell" class="${mode === "shell" ? "on" : ""}">Command</button></div>
      <form id="job-form">
      ${mode === "agent" ? `
        <div class="field"><label>Agent</label><select name="agent">${(agents.length ? agents : ["claude"]).map((a) => `<option>${esc(a)}</option>`).join("")}</select></div>
        <div class="field"><label>Prompt</label><textarea name="prompt" required autofocus placeholder="Fix the failing tests and explain what was wrong"></textarea></div>
        <div class="field"><label>Git repository (optional)</label><input name="repo" placeholder="https://github.com/you/project.git"></div>`
      : `<div class="field"><label>Command</label><textarea name="script" required autofocus placeholder="cargo test --release"></textarea></div>
         <div class="field"><label>Git repository (optional)</label><input name="repo" placeholder="https://github.com/you/project.git"></div>`}
        <div class="grid2">
          <div class="field"><label>Device</label><select name="device"><option value="">Automatic</option>${online.map((d) => `<option value="${esc(d.info.device_id)}" ${d.info.device_id === deviceId ? "selected" : ""}>${esc(d.info.name)} · ${gb(d.schedulable_mb)} free</option>`).join("")}</select></div>
          <div class="field"><label>Memory to reserve (MB)</label><input name="mem" type="number" min="1" value="${mode === "agent" ? 768 : 256}"></div>
          <div class="field"><label>Timeout (seconds)</label><input name="timeout" type="number" min="1" placeholder="none"></div>
          <div class="field"><label>Memory limit (MB)</label><input name="maxmem" type="number" min="1" placeholder="none"></div>
        </div>
        <div class="actions"><button type="button" class="btn" data-action="dismiss">Cancel</button><button class="btn primary" type="submit">Run</button></div>
      </form>`);
    $("#dialog").querySelectorAll("[data-mode]").forEach((b) => (b.onclick = () => { mode = b.dataset.mode; draw(); }));
    $("#job-form").onsubmit = async (e) => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.target));
      const kind = mode === "agent" ? { type: "agent", agent: f.agent, prompt: f.prompt, args: [] } : { type: "shell", script: f.script };
      const spec = {
        kind,
        resources: { mem_mb: Number(f.mem) || 256, cpu: 1 },
        limits: { ...(f.timeout ? { timeout_secs: Number(f.timeout) } : {}), ...(f.maxmem ? { max_mem_mb: Number(f.maxmem) } : {}) },
        placement: f.device ? { device: f.device } : {},
        workspace: f.repo ? { type: "git", url: f.repo } : { type: "isolated" },
        ...(mode === "agent" ? { name: f.agent + " agent" } : {}),
      };
      try {
        const job = await api("/api/jobs", { method: "POST", body: JSON.stringify(spec) });
        S.jobs.set(job.id, job);
        closeDialog();
        S.view = "jobs"; S.filter = "all";
        select("job", job.id);
      } catch (err) { toast(err.message); }
    };
  };
  draw();
}

async function pairDialog(role = "worker") {
  try {
    const { code, expires_ms } = await api("/api/pair/code", { method: "POST", body: JSON.stringify({ role }) });
    const host = location.host;
    if (role === "client") {
      openDialog(`<h2>Pair a phone or controller</h2><p class="lede">Enter this one-time code in the Mitochondria phone app, or run <code>mito pair --url http://${esc(host)} ${esc(code)}</code>. It can submit and watch jobs but cannot add or manage devices. It works for ten minutes, until ${new Date(expires_ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.</p>
        <div class="code-big">${esc(code.slice(0, 3))} ${esc(code.slice(3))}</div>
        <div class="actions"><button class="btn" data-action="pair">Add a device instead</button><button class="btn primary" data-action="dismiss">Done</button></div>`);
      return;
    }
    openDialog(`<h2>Add a device</h2><p class="lede">Run a worker on the new device with this one-time code. It works for ten minutes, until ${new Date(expires_ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.</p>
      <div class="code-big">${esc(code.slice(0, 3))} ${esc(code.slice(3))}</div>
      <div class="field"><label>Laptop or desktop (Linux, macOS, Windows)</label><code class="codeline">mito-worker --coordinator ${esc(host)} --pair ${esc(code)}</code></div>
      <div class="field"><label>Android phone, in Termux</label><code class="codeline">termux-wake-lock; ./mito-worker --coordinator ${esc(host)} --pair ${esc(code)} --min-battery 30</code></div>
      <p class="hint">Controlling jobs from a phone instead? <button class="ghost-btn" data-action="pair-client">Get a controller code</button></p>
      <p class="hint">On the same Wi-Fi you can leave out <code>--coordinator</code>: the worker finds this coordinator by itself. Across networks, use its Tailscale address.</p>
      <div class="actions"><button class="btn primary" data-action="dismiss">Done</button></div>`);
  } catch (e) { toast(e.message); }
}

function loginView(msg) {
  $("#list").innerHTML = `<div class="empty"><form id="login" style="width:min(380px,100%)"><div class="ic-big">${icon("key")}</div>
    <h3>Connect to your coordinator</h3><p>${esc(msg || "Paste the admin token the coordinator printed when it started.")}</p>
    <div class="field"><input name="token" placeholder="Token" autofocus autocomplete="off"></div>
    <button class="btn primary" style="width:100%" type="submit">Connect</button></form></div>`;
  $("#login").onsubmit = (e) => {
    e.preventDefault();
    const t = new FormData(e.target).get("token").trim();
    if (t) { localStorage.setItem("mito-token", t); boot(); }
  };
}

function logout(msg) {
  localStorage.removeItem("mito-token");
  S.token = null;
  ws?.close();
  loginView(msg);
}

// ---------- selection & events ----------
function syncHash() {
  const p = new URLSearchParams();
  if (S.view === "jobs") p.set("view", S.filter === "all" ? "jobs" : S.filter);
  if (S.sel) p.set(S.sel.kind, S.sel.id);
  const h = p.toString();
  history.replaceState(null, "", h ? "#" + h : location.pathname);
}

function select(kind, id) {
  S.sel = { kind, id };
  queueMicrotask(syncHash);
  if (kind === "job") loadLogs(id);
  lastDetail = "";
  render();
}

document.addEventListener("click", async (e) => {
  const t = e.target.closest("[data-nav],[data-device],[data-job],[data-action],#scrim");
  if (!t) return;
  if (t.id === "scrim") return closeDialog();
  if (t.dataset.nav) {
    const [view, filter] = t.dataset.nav.split(":");
    S.view = view; S.filter = filter || "all";
    if (S.sel?.kind === "device" && view === "jobs") S.sel = null;
    if (view === "devices") S.sel = null;
    syncHash();
    return render();
  }
  if (t.dataset.device) {
    if (S.view !== "devices") S.view = "devices";
    return select("device", t.dataset.device);
  }
  if (t.dataset.job) {
    if (S.view !== "jobs") { S.view = "jobs"; S.filter = "all"; }
    return select("job", t.dataset.job);
  }
  const a = t.dataset.action;
  try {
    if (a === "close") { S.sel = null; syncHash(); render(); }
    else if (a === "dismiss") closeDialog();
    else if (a === "new") newJobDialog();
    else if (a === "new-here") newJobDialog(S.sel?.id);
    else if (a === "pair") pairDialog();
    else if (a === "pair-client") pairDialog("client");
    else if (a === "drain") {
      const d = S.devices.get(S.sel.id);
      const v = await api(`/api/devices/${encodeURIComponent(d.info.device_id)}/drain`, { method: "POST", body: JSON.stringify({ drain: !d.draining }) });
      S.devices.set(v.info.device_id, v); render();
      toast(v.draining ? `${v.info.name} will take no new work` : `${v.info.name} is taking work again`);
    } else if (a === "clean") {
      const id = encodeURIComponent(S.sel.id);
      const mbText = (mb) => (mb >= 1024 ? (mb / 1024).toFixed(1) + " GB" : mb + " MB");
      toast("Measuring…");
      const preview = await api(`/api/devices/${id}/clean`, { method: "POST", body: JSON.stringify({ kinds: [], dry_run: true }) });
      if (!preview.freed_mb) toast("Nothing to clear");
      else if (confirm(`Clear finished job folders and caches on this device? This frees about ${mbText(preview.freed_mb)}. Running jobs and installed tools are not touched.`)) {
        const r = await api(`/api/devices/${id}/clean`, { method: "POST", body: JSON.stringify({ kinds: [], dry_run: false }) });
        toast(`Freed ${mbText(r.freed_mb)}` + (r.skipped && r.skipped.length ? ` (skipped: ${r.skipped.join("; ")})` : ""));
      }
    } else if (a === "cancel") {
      const j = await api(`/api/jobs/${encodeURIComponent(S.sel.id)}/cancel`, { method: "POST", body: "{}" });
      S.jobs.set(j.id, j); render();
    } else if (a === "pause" || a === "resume") {
      const j = await api(`/api/jobs/${encodeURIComponent(S.sel.id)}/${a}`, { method: "POST", body: "{}" });
      S.jobs.set(j.id, j); render();
      toast(a === "pause" ? "Pausing… the job keeps its memory and frees its CPU" : "Resuming…");
    } else if (a === "rerun") {
      const old = S.jobs.get(S.sel.id);
      const j = await api("/api/jobs", { method: "POST", body: JSON.stringify(old.spec) });
      S.jobs.set(j.id, j); select("job", j.id);
    }
  } catch (err) { if (err.message !== "unauthorized") toast(err.message); }
});

document.addEventListener("keydown", (e) => {
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName);
  if (e.key === "Escape") {
    if (!$("#dialog").hidden) return closeDialog();
    if (typing) return document.activeElement.blur();
    if (S.sel) { S.sel = null; render(); }
  } else if (!typing && e.key === "/") { e.preventDefault(); $("#search").focus(); }
  else if (!typing && e.key.toLowerCase() === "n" && S.token) { e.preventDefault(); newJobDialog(); }
});
$("#search").addEventListener("input", (e) => { S.q = e.target.value; render(); });
$("#new-btn").innerHTML = icon("edit");
$("#new-btn").onclick = () => S.token && newJobDialog();
$("#pair-btn").onclick = () => S.token && pairDialog();
function paintTheme() { $("#theme-btn").innerHTML = icon(document.documentElement.dataset.theme === "dark" ? "sun" : "moon"); }
$("#theme-btn").onclick = () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  localStorage.setItem("mito-theme", next);
  paintTheme();
};
paintTheme();

// ---------- live data ----------
let ws = null;
function recordDevice(d) {
  S.devices.set(d.info.device_id, d);
  if (!d.online) return;
  const h = S.devHist.get(d.info.device_id) || [];
  h.push({ cpu: d.resources.cpu_usage, free: d.resources.mem_available_mb });
  if (h.length > 90) h.shift();
  S.devHist.set(d.info.device_id, h);
}
function recordCluster() {
  const free = [...S.devices.values()].filter((d) => d.online).reduce((a, d) => a + d.resources.mem_available_mb, 0);
  S.memHist.push(free);
  if (S.memHist.length > 120) S.memHist.shift();
}
setInterval(() => { if (S.token && S.online) { recordCluster(); schedule(); } }, 2000);

function connect() {
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  ws = new WebSocket(`${proto}//${location.host}/api/events?token=${encodeURIComponent(S.token)}`);
  ws.onopen = async () => {
    S.online = true;
    await refresh();
  };
  ws.onmessage = (m) => {
    const ev = JSON.parse(m.data);
    for (const cb of eventListeners) cb(ev);
    if (ev.type === "device") recordDevice(ev.device);
    else if (ev.type === "job") S.jobs.set(ev.job.id, ev.job);
    else if (ev.type === "log") return appendLog(ev.job_id, ev.chunk);
    else if (ev.type === "lagged") refresh();
    schedule();
  };
  ws.onclose = () => {
    S.online = false;
    schedule();
    if (S.token) setTimeout(connect, 2000);
  };
}

async function refresh() {
  const [devices, jobs] = await Promise.all([api("/api/devices"), api("/api/jobs?limit=1000")]);
  S.devices.clear();
  devices.forEach(recordDevice);
  S.jobs.clear();
  jobs.forEach((j) => S.jobs.set(j.id, j));
  if (!S.memHist.length) recordCluster();
  render();
}

async function boot() {
  const hash = new URLSearchParams(location.hash.slice(1));
  const fromHash = hash.get("token");
  if (fromHash) localStorage.setItem("mito-token", fromHash);
  const v = hash.get("view");
  if (v) { S.view = "jobs"; S.filter = v === "jobs" ? "all" : v; }
  if (hash.get("job")) { S.view = "jobs"; S.sel = { kind: "job", id: hash.get("job") }; }
  if (hash.get("device")) S.sel = { kind: "device", id: hash.get("device") };
  hash.delete("token");
  history.replaceState(null, "", hash.toString() ? "#" + hash : location.pathname);
  S.token = localStorage.getItem("mito-token");
  if (!S.token) return loginView();
  if (S.sel?.kind === "job") loadLogs(S.sel.id);
  try {
    await refresh();
    connect();
  } catch (e) {
    if (e.message !== "unauthorized") loginView("Cannot reach the coordinator: " + e.message);
  }
}
setInterval(() => { if (S.view === "jobs" || S.sel?.kind === "job") schedule(); }, 1000);
boot();
