// Weft desktop UI. Talks to the app (Rust) with `invoke`; the app forwards
// /api/... calls to the coordinator with its own token.

const { invoke } = window.__TAURI__.core;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const api = (method, path, body) => invoke("api", { method, path, body: body ?? null });

const REPO = "https://github.com/FirePheonix/agent-distib-compute";
const RELEASES = `${REPO}/releases/latest/download`;

// Placeholder account until Weft has sign-in.
const PROFILE = { name: "Alex Morgan", email: "alex@weft.dev", plan: "Pro trial", left: "12 days left" };
const initials = (n) => n.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();

// ----- icons (24px strokes) ----------------------------------------------------

const P = {
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5"/>',
  jobs: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  devices: '<rect x="2" y="4" width="14" height="10" rx="2"/><path d="M6 18h6M9 14v4"/><rect x="17" y="8" width="5" height="12" rx="1.5"/>',
  computer: '<rect x="4" y="4" width="16" height="16" rx="3"/><rect x="9" y="9" width="6" height="6" rx="1"/><path d="M9 1v3M15 1v3M9 20v3M15 20v3M1 9h3M1 15h3M20 9h3M20 15h3"/>',
  add: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  pencil: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  pause: '<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>',
  play: '<path d="M7 4.5v15a1 1 0 0 0 1.5.86l12-7.5a1 1 0 0 0 0-1.72l-12-7.5A1 1 0 0 0 7 4.5Z"/>',
  stop: '<rect x="5" y="5" width="14" height="14" rx="2"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8 12.5 2.8 2.8L16.5 9.5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  alert: '<path d="M12 3 2 20h20L12 3Z"/><path d="M12 10v4M12 17h.01"/>',
  mem: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10v4M11 10v4M15 10v4M7 18v2M12 18v2M17 18v2"/>',
  cpu: '<rect x="5" y="5" width="14" height="14" rx="2"/><path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3"/>',
  disk: '<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6"/><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
  wifi: '<path d="M2 8.5a15 15 0 0 1 20 0M5 12a10 10 0 0 1 14 0M8.5 15.5a5 5 0 0 1 7 0"/><path d="M12 19h.01"/>',
  server: '<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/>',
  bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z"/>',
  bot: '<rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 4v4M9 13h.01M15 13h.01M9 17h6"/>',
  terminal: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="m7 9 3 3-3 3M13 15h4"/>',
  phone: '<rect x="7" y="2" width="10" height="20" rx="2.5"/><path d="M11 18h2"/>',
  laptop: '<rect x="4" y="5" width="16" height="11" rx="2"/><path d="M2 19h20"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5M21 12H9"/>',
  redo: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  keyboard: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
  arrowUp: '<path d="M12 19V5M5 12l7-7 7 7"/>',
  board: '<rect x="3" y="4" width="5" height="16" rx="1.5"/><rect x="10" y="4" width="5" height="10" rx="1.5"/><rect x="17" y="4" width="4" height="13" rx="1.5"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  sparkle: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8Z"/>',
  loom: '<path d="M5 4v16M10 4v16M15 4v16M20 4v16"/><path d="M2 8h6.5a2 2 0 0 1 2 2 2 2 0 0 0 2 2H22M2 16h4.5a2 2 0 0 0 2-2 2 2 0 0 1 2-2" opacity=".7"/>',
  battery: '<rect x="2" y="7" width="17" height="10" rx="2"/><path d="M22 11v2"/>',
};
const icon = (n, cls = "") => `<svg class="${cls}" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${P[n] || ""}</svg>`;
const MARK = `<svg viewBox="0 0 32 32"><path d="M9 11h14M9 16h14M9 21h14M13 7v18M19 7v18"/></svg>`;

// ----- formatting ---------------------------------------------------------------

const gb = (v) => { const mb = Number(v) || 0; return (mb >= 1024 ? `${(mb / 1024).toFixed(mb >= 10240 ? 0 : 1)} GB` : `${Math.round(mb)} MB`); };
function dur(ms) {
  if (ms == null || ms < 0) return "–";
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}
function ago(ms) {
  if (!ms) return "–";
  const d = Date.now() - ms;
  if (d < 60_000) return "just now";
  if (d < 3_600_000) return `${Math.floor(d / 60_000)}m ago`;
  if (d < 86_400_000) return `${Math.floor(d / 3_600_000)}h ago`;
  return new Date(ms).toLocaleDateString([], { month: "short", day: "numeric" });
}
const time = (ms) => (ms ? new Date(ms).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit" }) : "–");

// ----- state ----------------------------------------------------------------------

const S = {
  app: null,
  view: "home",
  jobs: [],
  devices: [],
  cluster: null,
  netError: null,
  jobsView: "board",
  filter: "all",
  q: "",
  sel: new Set(),
  focus: null, // { type: "job" | "device", id }
  logs: null,
  addKind: "app",
  code: null,
  autostart: false,
  composer: { mode: "command", agent: "claude", device: "" },
  sig: "",
};

const TERMINAL = new Set(["succeeded", "failed", "cancelled", "timed_out", "memory_exceeded"]);
const STATE = {
  queued: { label: "Queued", c: "c-amber", col: "queued" },
  assigned: { label: "Starting", c: "c-blue", col: "running", pulse: true },
  running: { label: "Running", c: "c-blue", col: "running", pulse: true },
  orphaned: { label: "Device lost", c: "c-orange", col: "running" },
  paused: { label: "Paused", c: "c-violet", col: "paused" },
  succeeded: { label: "Done", c: "c-green", col: "done" },
  failed: { label: "Failed", c: "c-red", col: "failed" },
  cancelled: { label: "Cancelled", c: "c-dim", col: "failed" },
  timed_out: { label: "Timed out", c: "c-red", col: "failed" },
  memory_exceeded: { label: "Out of memory", c: "c-red", col: "failed" },
};
const COLUMNS = [
  ["queued", "Queued", "c-amber", "Jobs wait here until a device has room."],
  ["running", "Running", "c-blue", "Nothing running right now."],
  ["paused", "Paused", "c-violet", "Pause a job to free its CPU without losing progress."],
  ["done", "Done", "c-green", "Finished jobs land here."],
  ["failed", "Failed", "c-red", "Nothing has failed. Nice."],
];
const FILTERS = [["all", "All"], ...COLUMNS.map(([id, label]) => [id, label])];
const inCol = (j, col) => (STATE[j.state]?.col || "queued") === col;
const needsYou = () => S.jobs.filter((j) => ["failed", "timed_out", "memory_exceeded", "orphaned"].includes(j.state));

function stateChip(state) {
  const s = STATE[state] || { label: state, c: "c-dim" };
  return `<span class="chip"><span class="dot ${s.c} ${s.pulse ? "pulse" : ""}"></span>${esc(s.label)}</span>`;
}
function deviceState(d) {
  if (!d.online) return ["Offline", "c-dim"];
  if (d.draining) return ["Draining", "c-violet"];
  if (!d.resources.accepting) return ["Not sharing", "c-orange"];
  return ["Online", "c-green"];
}
function deviceChip(d) {
  const [label, c] = deviceState(d);
  return `<span class="chip" title="${esc(d.resources.not_accepting_reason || "")}"><span class="dot ${c} ${d.online && d.running_jobs.length ? "pulse" : ""}"></span>${label}</span>`;
}
const platformIcon = (p) => (p === "android" ? "phone" : p === "linux" ? "server" : "laptop");

const devById = (id) => S.devices.find((d) => d.info.device_id === id);
const devName = (id) => devById(id)?.info.name;
const myDeviceId = () => S.app?.worker?.device_id;

// ----- memory: where it goes, and who may change it ------------------------------------

const MB = window.WeftMemoryBar;
// A placeholder the memory bar is drawn into after each render (see paintBars).
const barHost = (d) => `<div class="mbar-host" data-mbar="${esc(d.info.device_id)}"></div>`;
function paintBars() {
  $$("[data-mbar]").forEach((el) => {
    const d = devById(el.dataset.mbar);
    if (!d || !d.online || !MB) { el.textContent = ""; return; }
    const jobs = S.jobs.filter((j) => j.device_id === d.info.device_id && !TERMINAL.has(j.state));
    MB.renderMemoryBar(el, MB.segments(d, jobs), { device: d });
  });
}
function memJobLines(d) {
  const jobs = S.jobs.filter((j) => j.device_id === d.info.device_id && !TERMINAL.has(j.state) && j.mem_now_mb != null);
  return jobs.length ? `<div class="mbar-jobs">${jobs.map((j) => `<div><b>${esc(MB.jobLabel(j))}</b><span>${esc(MB.jobLine(j))}</span></div>`).join("")}</div>` : "";
}
// "Memory for Weft" on another device, if its owner allows it.
function remoteMemory(d) {
  if (!S.app.is_admin || !d.online || d.info.device_id === myDeviceId()) return "";
  if (d.info.remote_share === false) return `<p class="hint">This device doesn't allow changes from other devices.</p>`;
  const r = d.resources;
  const max = Math.max(512, r.mem_total_mb);
  const cur = r.share?.mem_mb;
  const v = cur ?? max;
  return `<div class="slider-row"><div class="slider-top"><span class="lbl">${icon("mem")}Memory for Weft</span><span class="val" id="rval">${cur == null ? "No limit" : gb(cur)} <small>of ${gb(max)}</small></span></div>
    <input type="range" data-remote-mem="${esc(d.info.device_id)}" min="512" max="${max}" step="256" value="${v}" style="--p:${((v - 512) / Math.max(1, max - 512)) * 100}%">
    <div class="slider-hint">Running work is never stopped by lowering this; new work waits.</div></div>`;
}
function bindRemoteMemory() {
  const r = $("[data-remote-mem]");
  if (!r) return;
  const min = Number(r.min), max = Number(r.max);
  r.oninput = () => {
    const v = Number(r.value);
    r.style.setProperty("--p", `${((v - min) / Math.max(1, max - min)) * 100}%`);
    $("#rval").innerHTML = `${v >= max ? "No limit" : gb(v)} <small>of ${gb(max)}</small>`;
  };
  r.onchange = async () => {
    const d = devById(r.dataset.remoteMem);
    const v = Number(r.value);
    try {
      await api("PUT", `/api/devices/${encodeURIComponent(r.dataset.remoteMem)}/share`, { ...(d?.resources.share || {}), mem_mb: v >= max ? null : v });
      toast("Memory limit sent");
      tick(true);
    } catch (e) { fail(e); }
  };
}

function jobTitle(j) {
  const k = j.spec.kind;
  if (j.spec.name) return j.spec.name;
  if (k.type === "shell") return k.script;
  if (k.type === "command") return [k.program, ...(k.args || [])].join(" ");
  return `${k.agent}: ${k.prompt}`;
}
function jobWhat(j) {
  const k = j.spec.kind;
  if (k.type === "agent") return k.prompt;
  if (k.type === "shell") return k.script;
  return [k.program, ...(k.args || [])].join(" ");
}
const jobKind = (j) => (j.spec.kind.type === "agent" ? j.spec.kind.agent : j.spec.kind.type === "shell" ? "Shell" : "Command");
const jobKindIcon = (j) => (j.spec.kind.type === "agent" ? "bot" : "terminal");
function jobBubble(j, sm = false) {
  const name = devName(j.device_id);
  return `<span class="bubble ${sm ? "sm" : ""}">${name ? esc(name[0].toUpperCase()) : icon(jobKindIcon(j))}</span>`;
}
function jobNote(j) {
  const run = j.started_ms ? dur((j.finished_ms || Date.now()) - j.started_ms) : null;
  switch (STATE[j.state]?.col) {
    case "queued": return [`c-amber`, j.pending_reason ? `Waiting: ${j.pending_reason}` : "Waiting for a device"];
    case "running": return j.state === "orphaned" ? ["c-orange", "Device dropped off; waiting for it"] : ["dim", `Running for ${run || "0s"}`];
    case "paused": return ["c-violet", "Paused, memory kept"];
    case "done": return ["dim", `Finished in ${run || "0s"}`];
    default: return ["c-red", j.error || (j.exit_code != null ? `Exit code ${j.exit_code}` : STATE[j.state]?.label || j.state)];
  }
}

// ----- toasts, modals, menu --------------------------------------------------------

function toast(msg, err = false) {
  const el = document.createElement("div");
  el.className = "toast" + (err ? " err" : "");
  el.textContent = msg;
  $("#toasts").append(el);
  setTimeout(() => el.remove(), err ? 6000 : 3200);
}
const fail = (e) => toast(String(e?.message || e), true);

function openModal(html) {
  const m = $("#modal");
  m.innerHTML = `<div class="modal">${html}</div>`;
  m.hidden = false;
  setTimeout(() => $("input, textarea", m)?.focus(), 30);
}
function closeModal() { $("#modal").hidden = true; $("#modal").innerHTML = ""; }
$("#modal").addEventListener("mousedown", (e) => { if (e.target.id === "modal") closeModal(); });

function confirmModal(title, text, okLabel, onOk) {
  openModal(`<h2>${esc(title)}</h2><p class="lede">${esc(text)}</p>
    <div class="actions"><button class="btn" data-x="modal-close">Cancel</button><button class="btn ink" id="ok">${esc(okLabel)}</button></div>`);
  $("#ok").onclick = async () => { closeModal(); try { await onOk(); } catch (e) { fail(e); } };
}

function toggleMenu(open = $("#profile-menu").hidden) {
  const m = $("#profile-menu");
  if (!open) { m.hidden = true; return; }
  m.innerHTML = `<div class="menu-head"><span class="avatar lg">${initials(PROFILE.name)}</span><div><b>${esc(PROFILE.name)}</b><span>${esc(PROFILE.email)}</span><br><span class="chip"><span class="dot c-amber"></span>${PROFILE.plan} · ${PROFILE.left}</span></div></div>
    <button data-x="fake">${icon("user")}Your profile</button>
    <button data-view="computer">${icon("gear")}Settings</button>
    ${S.app?.is_admin ? `<button data-view="add">${icon("add")}Add a device</button>` : ""}
    <button data-x="shortcuts">${icon("keyboard")}Keyboard shortcuts<span class="kbd">?</span></button>
    <hr><button data-x="fake">${icon("logout")}Sign out</button>`;
  m.hidden = false;
}
document.addEventListener("mousedown", (e) => {
  if (!$("#profile-menu").hidden && !e.target.closest(".profile-wrap")) toggleMenu(false);
});

function shortcuts() {
  openModal(`<h2>Keyboard shortcuts</h2><p class="lede">Work faster without the mouse.</p>
    <dl class="kv">
      <dt><span class="chip">N</span></dt><dd>New job</dd>
      <dt><span class="chip">/</span></dt><dd>Search jobs</dd>
      <dt><span class="chip">1</span> – <span class="chip">4</span></dt><dd>Home, Jobs, Devices, This computer</dd>
      <dt><span class="chip">B</span></dt><dd>Switch Jobs between board and list</dd>
      <dt><span class="chip">Esc</span></dt><dd>Close a panel or dialog</dd>
    </dl><div class="actions"><button class="btn ink" data-x="modal-close">Done</button></div>`);
}

// ----- onboarding ----------------------------------------------------------------------

function renderOnboard(step = "choose") {
  $("#shell").hidden = true;
  const ob = $("#onboard");
  ob.hidden = false;
  const head = `<div class="mark-lg">${MARK}</div>`;
  if (step === "choose") {
    ob.innerHTML = `<div class="ob">${head}
      <h1>hi ${esc(PROFILE.name.split(" ")[0])}, welcome to weft.</h1>
      <p class="lede">Your laptops, desktops and phone, working as one computer. Agents and jobs run wherever there is room, and you choose how much of this machine to share.</p>
      <div class="choices">
        <button class="choice" data-x="host"><span class="bubble">${icon("server")}</span><h3>Start a network here</h3><p>This computer keeps track of your devices and jobs. Pick the machine that is on the most, like your desktop.</p></button>
        <button class="choice" data-x="join-form"><span class="bubble">${icon("wifi")}</span><h3>Join a network</h3><p>Weft is already running on another computer? Get a code there under <b>Add a device</b> and enter it here.</p></button>
      </div></div>`;
    return;
  }
  ob.innerHTML = `<div class="ob" style="max-width:600px">${head}
    <h1>Join a network</h1>
    <p class="lede">On the computer running Weft, open <b>Add a device</b>, choose <b>Weft app (laptop or phone)</b>, and enter what it shows.</p>
    <form class="ob-form" id="join-form">
      <div class="field"><label>Address</label><input name="address" placeholder="192.168.1.20:7070, or leave empty to search this Wi-Fi" autocomplete="off" spellcheck="false"></div>
      <div class="row2">
        <div class="field"><label>Code</label><input name="code" placeholder="123 456" inputmode="numeric" autocomplete="off" required style="font-size:18px;letter-spacing:.12em;font-weight:600"></div>
        <div class="field"><label>Name for this computer</label><input name="name" placeholder="${esc(S.app?.machine?.hostname || "")}" autocomplete="off"></div>
      </div>
      <div class="actions"><button type="button" class="btn lg" data-x="onboard-back">Back</button><button class="btn ink lg" type="submit">Join network</button></div>
    </form></div>`;
  $("#join-form").onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const btn = $('button[type="submit"]', e.target);
    btn.disabled = true;
    btn.textContent = f.address.trim() ? "Joining…" : "Searching this Wi-Fi…";
    try {
      S.app = await invoke("join", { address: f.address, code: f.code, name: f.name || null });
      S.view = "home";
      await tick(true);
      toast("Joined. This computer is now sharing with your network.");
    } catch (err) { fail(err); btn.disabled = false; btn.textContent = "Join network"; }
  };
}

// ----- sidebar and header ------------------------------------------------------------

function renderSide() {
  const a = S.app;
  const running = S.jobs.filter((j) => ["running", "assigned"].includes(j.state)).length;
  const online = S.devices.filter((d) => d.online).length;
  const items = [
    ["home", "Home", "home", ""],
    ["loom", "Loom", "loom", running ? `<span class="count live">${running}</span>` : ""],
    ["jobs", "Jobs", "jobs", running ? `<span class="count live">${running}</span>` : S.jobs.length ? `<span class="count">${S.jobs.length}</span>` : ""],
    ["devices", "Devices", "devices", S.devices.length ? `<span class="count">${online}</span>` : ""],
    ["computer", "This computer", "computer", a.sharing.paused ? `<span class="count">Paused</span>` : ""],
    ...(a.is_admin ? [["add", "Add a device", "add", ""]] : []),
  ];
  $("#nav").innerHTML = items.map(([id, label, ic, extra]) => `<button class="nav-item ${S.view === id ? "on" : ""}" data-view="${id}">${icon(ic)}${label}${extra}</button>`).join("");
  $("#side-new").innerHTML = icon("pencil");
  const recent = S.jobs.slice(0, 30);
  $("#recent").innerHTML = recent.length
    ? recent.map((j) => `<button data-job="${esc(j.id)}" title="${esc(jobTitle(j))}"><span class="dot ${STATE[j.state]?.c || "c-dim"} ${STATE[j.state]?.pulse ? "pulse" : ""}"></span><span>${esc(jobTitle(j))}</span></button>`).join("")
    : `<div class="recent-empty">${a.can_control ? "Jobs you run show up here." : "This computer only shares."}</div>`;
  $("#profile").innerHTML = `<span class="avatar">${initials(PROFILE.name)}</span><div class="who"><b>${esc(PROFILE.name)}</b><span>${esc(PROFILE.email)}</span></div>
    <button class="ghost-ic" data-x="theme" title="Theme">${icon("moon")}</button><button class="ghost-ic" data-x="fake" title="Sign out">${icon("logout")}</button>`;
}

function netLabel() {
  const a = S.app;
  if (S.netError) return ["c-red", "Can't reach the coordinator"];
  const w = a.worker;
  const bad = w && w.state !== "connected";
  if (a.mode === "host") return [bad ? "c-orange" : "c-green", `${a.name}'s network · Hosting on ${a.lan_address || "this computer"}`];
  return [bad ? "c-orange" : "c-green", `Joined ${(a.url || "").replace(/^https?:\/\//, "")}${bad ? ` · ${w.state}` : ""}`];
}

function renderHead() {
  const a = S.app;
  const [c, label] = netLabel();
  const net = `<button class="pill-btn" data-view="computer"><span class="dot ${c}"></span><span>${esc(label)}</span>${icon("chevron")}</button>`;
  const newJob = a.can_control ? `<button class="btn ink" data-x="new">${icon("plus")}New job</button>` : "";
  const titled = (t, sub, right = newJob) => `<span class="title">${t}</span><span class="sub">${esc(sub)}</span><span class="grow"></span>${right}`;
  $("#head").innerHTML = {
    home: () => `${net}<span class="grow"></span>${newJob}`,
    loom: () => titled("Loom", "Every agent on every device, as it works.", newJob),
    jobs: () => titled("Jobs", "Everything your devices run, from queued to done."),
    devices: () => titled("Devices", "Every computer and phone lending its power.", a.is_admin ? `<button class="btn ink" data-view="add">${icon("plus")}Add a device</button>` : ""),
    computer: () => titled("This computer", `${a.name} · ${a.machine.platform} · ${a.machine.cpu_cores} cores · ${gb(a.machine.mem_total_mb)}`, ""),
    add: () => titled("Add a device", "Codes work once, for ten minutes.", ""),
  }[S.view]();
}

function go(view) {
  if (S.view !== view) { S.view = view; S.sel.clear(); }
  toggleMenu(false);
  renderSide();
  renderHead();
  renderContent(true);
}

// ----- content -------------------------------------------------------------------

// Loom is the shared plain-JS view (shared/loom.js, copied into ui/shared by
// build.rs). It owns #content while it is shown and polls through `api`.
async function showLoom() {
  const c = $("#content");
  if (S.loom || S.loomLoading) return;
  S.loomLoading = true;
  try {
    const [{ mountLoom }, { mountTerminal }] = await Promise.all([import("./shared/loom.js"), import("./shared/terminal.js")]);
    if (S.view !== "loom") return;
    c.innerHTML = "";
    c.classList.add("flush");
    const getJson = (path) => api("GET", path);
    const postJson = (path, body) => api("POST", path, body);
    // No WebSocket here: Loom and the terminal poll through `api`.
    S.loom = mountLoom(c, { getJson, mountTerminal: (el, job) => mountTerminal(el, { jobId: job.id, io: { getJson, postJson } }) });
  } catch (e) { fail(e); } finally { S.loomLoading = false; }
}
function hideLoom() {
  if (!S.loom) return;
  S.loom();
  S.loom = null;
  const c = $("#content");
  c.classList.remove("flush");
  c.innerHTML = "";
  S.sig = "";
}

function renderContent(force) {
  if (!S.app?.mode) return;
  if (S.view === "loom") return void (S.app.can_control ? showLoom() : (hideLoom(), ($("#content").innerHTML = noControl("other devices' agents"))));
  hideLoom();
  if (!force && S.view === "home") return updateHomeLive();
  if (!force && S.view === "computer") return updateComputerLive();
  if (!force && S.view === "add") return;
  const sig = JSON.stringify([S.view, S.jobsView, S.filter, S.q, [...S.sel], S.focus, S.jobs, S.devices, S.app, S.netError]);
  if (!force && sig === S.sig) return;
  S.sig = sig;
  // Keep focus and caret in an input across re-renders (search box).
  const active = document.activeElement?.id;
  const caret = active ? document.activeElement.selectionStart : null;
  const c = $("#content");
  c.innerHTML = { home: viewHome, jobs: viewJobs, devices: viewDevices, computer: viewComputer, add: viewAdd }[S.view]();
  if (active && $("#" + active)) { const el = $("#" + active); el.focus(); try { el.setSelectionRange(caret, caret); } catch { /* not a text input */ } }
  bindContent();
  paintBars();
}

function noControl(what) {
  return `<div class="empty"><span class="bubble">${icon("computer")}</span><h3>This computer only shares</h3>
    <p>It joined with a worker-only code, so it lends its CPU and memory but can't see ${what}. To control the network from here, join again with a <b>Weft app (laptop or phone)</b> code.</p>
    <button class="btn" data-view="computer">This computer</button></div>`;
}

// ----- home ----------------------------------------------------------------------------

function homeMeta() {
  const online = S.devices.filter((d) => d.online);
  const free = online.reduce((s, d) => s + d.resources.mem_available_mb, 0);
  const cores = online.reduce((s, d) => s + d.resources.cpu_cores, 0);
  const running = S.jobs.filter((j) => ["running", "assigned"].includes(j.state)).length;
  return `<span><span class="dot c-green"></span>${online.length} of ${S.devices.length} devices online</span><span>${icon("cpu")}${cores} cores</span><span>${icon("mem")}${gb(free)} free</span><span><span class="dot c-blue ${running ? "pulse" : ""}"></span>${running} running</span>`;
}

function homeActivity() {
  const recent = S.jobs.slice(0, 6);
  if (!recent.length) return `<div class="list"><div class="empty" style="padding:36px 20px"><p style="margin:0">Nothing has run yet. Type a command above and press Enter.</p></div></div>`;
  return `<div class="list">${recent.map((j) => jobRow(j, false)).join("")}</div>`;
}

function viewHome() {
  const a = S.app;
  const first = PROFILE.name.split(" ")[0];
  if (!a.can_control) return `<div class="home"><div class="mark-lg">${MARK}</div><h1>hi ${esc(first)}, this computer is sharing.</h1>${noControl("jobs")}</div>`;
  const C = S.composer;
  const online = S.devices.filter((d) => d.online);
  const agents = [...new Set([...online.flatMap((d) => d.info.agents.map((x) => x.kind)), "claude", "codex", "opencode", "gemini", "aider"])];
  return `<div class="home">
    <div class="mark-lg">${MARK}</div>
    <h1>hi ${esc(first)}, your devices are ready.</h1>
    <p class="lede">Run a command or hand a task to an agent. Weft puts it on whichever device has the most room.</p>
    <div class="chips">
      <button class="sugg" data-sugg="tests">${icon("terminal")}Run the test suite on the best device</button>
      <button class="sugg" data-sugg="review">${icon("bot")}Ask Claude to review the open changes</button>
      <button class="sugg" data-sugg="pause">${icon(a.sharing.paused ? "play" : "pause")}${a.sharing.paused ? "Resume sharing this computer" : "Pause sharing this computer"}</button>
      ${a.is_admin ? `<button class="sugg" data-sugg="phone">${icon("phone")}Add my Android phone</button>` : ""}
    </div>
    <div class="composer ${C.mode === "command" ? "cmd" : ""}">
      <textarea id="compose" rows="2" placeholder="${C.mode === "command" ? "Run a command, like npm test or python train.py" : `Ask ${esc(C.agent)} to do something…`}" spellcheck="false"></textarea>
      <div class="composer-bar">
        <div class="seg"><button class="${C.mode === "command" ? "on" : ""}" data-mode="command">${icon("terminal")}Command</button><button class="${C.mode === "agent" ? "on" : ""}" data-mode="agent">${icon("bot")}Agent</button></div>
        ${C.mode === "agent" ? `<select id="c-agent">${agents.map((x) => `<option ${x === C.agent ? "selected" : ""}>${esc(x)}</option>`).join("")}</select>` : ""}
        <select id="c-device"><option value="">Best device</option>${online.map((d) => `<option value="${esc(d.info.device_id)}" ${C.device === d.info.device_id ? "selected" : ""}>${esc(d.info.name)}</option>`).join("")}</select>
        <span class="grow"></span>
        <button class="send" id="send" title="Run (Enter)">${icon("arrowUp")}</button>
      </div>
    </div>
    <div class="home-meta" id="home-meta">${homeMeta()}</div>
    <div class="section-title">Recent activity<span class="grow"></span><button class="btn sm" data-view="jobs">See all</button></div>
    <div id="home-activity">${homeActivity()}</div>
  </div>`;
}

function updateHomeLive() {
  const m = $("#home-meta");
  if (m) m.innerHTML = homeMeta();
  const act = $("#home-activity");
  if (act) act.innerHTML = homeActivity();
}

async function submitComposer() {
  const t = $("#compose");
  const text = t.value.trim();
  if (!text) return t.focus();
  const C = S.composer;
  try {
    const job = C.mode === "agent"
      ? await api("POST", "/api/agents", { agent: C.agent, prompt: text, args: [], ...(C.device ? { device: C.device } : {}), timeout_secs: 1800 })
      : await api("POST", "/api/jobs", { kind: { type: "shell", script: text }, resources: { mem_mb: 256, cpu: 1 }, limits: {}, placement: C.device ? { device: C.device } : {}, workspace: { type: "isolated" } });
    t.value = "";
    S.focus = { type: "job", id: job.id };
    await tick(true);
    toast(C.mode === "agent" ? `${C.agent} is on it` : "Job started");
  } catch (e) { fail(e); }
}

// ----- jobs ----------------------------------------------------------------------------

function jobRow(j, withCheck = true) {
  const [nc, note] = jobNote(j);
  const sub = j.device_id ? `${esc(devName(j.device_id) || j.device_id)} · ${esc(jobKind(j))}` : `<span class="${nc} c-text">${esc(note)}</span>`;
  return `<div class="row ${withCheck ? "jobs-grid" : ""} ${S.sel.has(j.id) ? "sel" : ""} ${S.focus?.id === j.id ? "focus" : ""}" data-job="${esc(j.id)}" ${withCheck ? "" : 'style="grid-template-columns:minmax(0,1fr) auto 76px"'}>
    ${withCheck ? `<div class="cb ${S.sel.has(j.id) ? "on" : ""}" data-sel="${esc(j.id)}"></div>` : ""}
    <div class="main">${jobBubble(j)}<div class="t"><b><span class="tx">${esc(jobTitle(j))}</span></b><span>${sub}</span></div></div>
    <div class="r">${j.spec.kind.type === "agent" ? `<span class="chip">${icon("bot")}${esc(j.spec.kind.agent)}</span>` : ""}${stateChip(j.state)}</div>
    ${withCheck ? `<div class="cell">${gb(j.spec.resources?.mem_mb || 0)}${j.peak_mem_mb ? `<small>peak ${gb(j.peak_mem_mb)}</small>` : ""}</div>` : ""}
    <div class="date">${ago(j.created_ms)}</div>
  </div>`;
}

function jobCard(j) {
  const [nc, note] = jobNote(j);
  const dn = devName(j.device_id);
  return `<div class="card ${S.focus?.id === j.id ? "focus" : ""}" data-job="${esc(j.id)}">
    <div class="top">${jobBubble(j, true)}<span>${esc(dn || "No device yet")}</span></div>
    <b>${esc(jobTitle(j))}</b>
    <div class="note ${nc} ${nc.startsWith("c-") ? "c-text" : ""}">${esc(note)}</div>
    <div class="foot"><span class="chip">${icon(jobKindIcon(j))}${esc(jobKind(j))}</span><span class="grow"></span>${ago(j.created_ms)}</div>
  </div>`;
}

function filteredJobs() {
  const q = S.q.trim().toLowerCase();
  return S.jobs.filter((j) => !q || `${j.id} ${jobTitle(j)} ${jobWhat(j)} ${devName(j.device_id) || ""}`.toLowerCase().includes(q));
}

function viewJobs() {
  if (!S.app.can_control) return noControl("jobs");
  const list = filteredJobs();
  const needs = needsYou().length;
  const toolbar = `<div class="toolbar">
    <div class="seg"><button class="${S.jobsView === "board" ? "on" : ""}" data-jview="board">${icon("board")}Board</button><button class="${S.jobsView === "list" ? "on" : ""}" data-jview="list">${icon("list")}List</button></div>
    ${S.jobsView === "list" ? `<div class="seg">${FILTERS.map(([id, label]) => {
      const n = id === "all" ? list.length : list.filter((j) => inCol(j, id)).length;
      return `<button class="${S.filter === id ? "on" : ""}" data-filter="${id}">${label}${n ? ` <span class="n">${n}</span>` : ""}</button>`;
    }).join("")}</div>` : ""}
    <span class="grow"></span>
    <label class="search">${icon("search")}<input id="q" placeholder="Search jobs" value="${esc(S.q)}" spellcheck="false"></label>
    ${needs ? `<button class="tag" data-x="needs"><span class="dot c-red"></span>Needs you · ${needs}</button>` : ""}
  </div>`;
  if (!S.jobs.length) {
    return toolbar + `<div class="empty"><span class="bubble">${icon("jobs")}</span><h3>No jobs yet</h3><p>Run a command or an agent, and Weft places it on the device with the most room.</p><button class="btn ink lg" data-x="new">${icon("plus")}New job</button></div>`;
  }
  if (S.jobsView === "board") {
    return toolbar + `<div class="board">${COLUMNS.map(([id, label, c, emptyText]) => {
      const items = list.filter((j) => inCol(j, id));
      return `<div class="col"><div class="col-head"><span class="dot ${c}"></span>${label}<span class="n">${items.length}</span></div>
        <div class="col-body">${items.length ? items.map(jobCard).join("") : `<div class="col-empty">${emptyText}</div>`}</div></div>`;
    }).join("")}</div>`;
  }
  const shown = list.filter((j) => S.filter === "all" || inCol(j, S.filter));
  const allSel = shown.length > 0 && shown.every((j) => S.sel.has(j.id));
  const someSel = shown.some((j) => S.sel.has(j.id));
  const selected = S.jobs.filter((j) => S.sel.has(j.id));
  return toolbar + (shown.length ? `<div class="list">
      <div class="list-head jobs-grid"><div class="cb ${allSel ? "on" : someSel ? "part" : ""}" data-sel-all></div><span>Job</span><span style="text-align:right">Status</span><span>Memory</span><span style="text-align:right">Created</span></div>
      ${shown.map((j) => jobRow(j)).join("")}</div>`
    : `<div class="empty"><h3>Nothing here</h3><p>Try another filter or search.</p></div>`)
    + (selected.length ? `<div class="bulk"><span class="count">${selected.length} selected</span>
      <button class="btn sm" data-bulk="pause">${icon("pause")}Pause</button><button class="btn sm" data-bulk="resume">${icon("play")}Resume</button>
      <button class="btn sm danger" data-bulk="cancel">${icon("stop")}Cancel</button><button class="ghost-ic" data-bulk="clear" title="Clear">${icon("x")}</button></div>` : "");
}

// ----- devices -------------------------------------------------------------------------

function viewDevices() {
  if (!S.app.can_control) return noControl("other devices");
  if (!S.devices.length) return `<div class="empty"><span class="bubble">${icon("devices")}</span><h3>No devices yet</h3><p>Add your laptop or phone to start sharing work.</p></div>`;
  const me = myDeviceId();
  return `<div class="list"><div class="list-head dev-grid"><span>Device</span><span>CPU</span><span>Memory</span><span class="agents">Agents</span><span style="text-align:right">Status</span></div>
    ${S.devices.map((d) => {
      const r = d.resources;
      const id = d.info.device_id;
      const used = r.mem_total_mb ? 1 - r.mem_available_mb / r.mem_total_mb : 0;
      const bat = r.battery ? ` · ${Math.round(r.battery.percent)}%${r.battery.charging ? " charging" : ""}` : "";
      return `<div class="row dev-grid ${S.focus?.id === id ? "focus" : ""}" data-device="${esc(id)}">
        <div class="main"><span class="bubble">${icon(platformIcon(d.info.platform))}</span><div class="t"><b><span class="tx">${esc(d.info.name)}</span>${id === me ? `<span class="chip">This computer</span>` : ""}</b><span>${esc(d.info.platform)} · ${esc(d.info.os_version)}${bat}</span></div></div>
        <div class="cell">${d.online ? `${Math.round(r.cpu_usage)}%` : "–"} <span class="dim">· ${esc(r.cpu_cores)} cores</span>${d.online ? `<div class="meter"><i style="width:${Math.round(r.cpu_usage)}%"></i></div>` : ""}</div>
        <div class="cell">${d.online ? `${gb(r.mem_available_mb)} free` : "–"}<small>of ${gb(r.mem_total_mb)} · ${d.running_jobs.length} job${d.running_jobs.length === 1 ? "" : "s"}</small>${d.online ? `<div class="meter ${used > .85 ? "warn" : ""}"><i style="width:${Math.round(used * 100)}%"></i></div>` : ""}</div>
        <div class="r agents" style="justify-content:flex-start">${d.info.agents.slice(0, 3).map((x) => `<span class="chip">${esc(x.kind)}</span>`).join("") || `<span class="dim">–</span>`}</div>
        <div class="r">${deviceChip(d)}</div>
      </div>`;
    }).join("")}</div>`;
}

// ----- this computer -----------------------------------------------------------

function statusBox() {
  const a = S.app;
  const w = a.worker;
  let title, text, ic, c;
  if (!w) { title = "Not sharing"; text = "This computer controls the network but doesn't lend its CPU or memory."; ic = "computer"; c = "c-dim"; }
  else if (a.sharing.paused) { title = "Sharing is paused"; text = "Running jobs finish; nothing new comes here until you resume."; ic = "pause"; c = "c-violet"; }
  else if (w.state === "connected") { title = "Sharing with your network"; text = `${w.running_jobs} job${w.running_jobs === 1 ? "" : "s"} running here, using ${gb(w.jobs_mem_mb)}.`; ic = "bolt"; c = "c-green"; }
  else { title = w.state === "failed" ? "Sharing stopped" : "Connecting…"; text = w.error || `The worker is ${w.state}.`; ic = "wifi"; c = "c-orange"; }
  return `<div class="status-box"><span class="bubble">${icon(ic)}</span><div class="grow"><b><span class="dot ${c} ${c === "c-green" && w?.running_jobs ? "pulse" : ""}"></span>${esc(title)}</b><p>${esc(text)}</p></div>
    ${w ? `<button class="btn ${a.sharing.paused ? "ink" : ""}" data-x="toggle-pause">${icon(a.sharing.paused ? "play" : "pause")}${a.sharing.paused ? "Resume sharing" : "Pause sharing"}</button>` : ""}</div>`;
}

function sliderModel() {
  const m = S.app.machine;
  // What the worker applies now (another device may have changed it), else what was saved.
  const live = devById(myDeviceId())?.resources?.share;
  const s = live ? { ...S.app.sharing, mem_mb: live.mem_mb ?? null, cpus: live.cpus ?? null, disk_mb: live.disk_mb ?? null } : S.app.sharing;
  return [
    { key: "mem_mb", label: "Memory", ic: "mem", min: 512, max: Math.max(1024, m.mem_total_mb), step: 256, val: s.mem_mb, fmt: gb, of: gb(m.mem_total_mb), hint: "Jobs together never use more than this. Weft also keeps some free for you." },
    { key: "cpus", label: "CPU cores", ic: "cpu", min: 1, max: Math.max(1, m.cpu_cores), step: 1, val: s.cpus, fmt: (v) => `${v} core${v == 1 ? "" : "s"}`, of: `${m.cpu_cores} cores`, hint: "How many cores Weft's jobs may reserve at once." },
    { key: "disk_mb", label: "Disk", ic: "disk", min: 1024, max: Math.max(2048, Math.min(m.disk_total_mb, 512 * 1024)), step: 1024, val: s.disk_mb, fmt: gb, of: gb(m.disk_total_mb), hint: "Space for job workspaces. Old ones are cleaned up after a day." },
  ];
}

function viewComputer() {
  const a = S.app;
  const w = a.worker;
  const addr = a.mode === "host" ? a.lan_address : (a.url || "").replace(/^https?:\/\//, "");
  const me = devById(myDeviceId());
  const sliders = sliderModel().map((s) => {
    const v = s.val ?? s.max;
    return `<div class="slider-row"><div class="slider-top"><span class="lbl">${icon(s.ic)}${s.label}</span><span class="val" id="val-${s.key}">${s.val == null ? "No limit" : s.fmt(v)} <small>of ${s.of}</small></span></div>
      <input type="range" data-slider="${s.key}" min="${s.min}" max="${s.max}" step="${s.step}" value="${v}" style="--p:${((v - s.min) / (s.max - s.min)) * 100}%" ${w ? "" : "disabled"}>
      <div class="slider-hint">${s.hint}</div></div>`;
  }).join("");
  return `${a.error ? `<div class="status-box" style="box-shadow:var(--hl-card),0 0 0 1px oklch(68% 0.19 25 / .5)"><span class="bubble">${icon("alert")}</span><div class="grow"><b>Something went wrong</b><p>${esc(a.error)}</p></div></div>` : ""}
  <div id="status-box">${statusBox()}</div>
  <div class="grid2">
    <div class="box"><h3>How much to share</h3><p class="hint">Changes reach the network within a few seconds.</p>${sliders}</div>
    ${me ? `<div class="box"><h3>Where memory goes</h3>${barHost(me)}${memJobLines(me)}</div>` : ""}
    <div>
      <div class="box"><h3>Network</h3>
        <dl class="kv">
          <dt>Role</dt><dd>${a.mode === "host" ? "Hosting the network" : "Joined a network"}${a.is_admin ? " · admin" : a.can_control ? " · can run jobs" : " · shares only"}</dd>
          <dt>${a.mode === "host" ? "Others join at" : "Coordinator"}</dt><dd class="mono">${esc(addr || "–")}</dd>
          <dt>Worker</dt><dd id="live-worker">${esc(w ? w.state : "off")}</dd>
          <dt>Device ID</dt><dd class="mono">${esc(w?.device_id || "–")}</dd>
          <dt>Version</dt><dd>${esc(a.version)}</dd>
        </dl></div>
      ${a.is_admin && w?.device_id ? storageBox(w.device_id, true) : ""}
      <div class="box">
        <div class="toggle-row"><div class="t"><b>Start Weft when I sign in</b><span>Shares in the background from the tray.</span></div><button class="switch ${S.autostart ? "on" : ""}" data-x="autostart"></button></div>
        <div class="toggle-row"><div class="t"><b>Leave this network</b><span>Stops sharing and forgets the network.</span></div><button class="btn danger" data-x="leave">${icon("logout")}Leave</button></div>
      </div>
    </div>
  </div>`;
}

function updateComputerLive() {
  const el = $("#live-worker");
  if (el) el.textContent = S.app.worker ? S.app.worker.state : "off";
  const box = $("#status-box");
  if (box && !document.activeElement?.matches("input[type=range]")) box.innerHTML = statusBox();
  paintBars();
}

let shareTimer;
function bindSliders() {
  $$("[data-slider]").forEach((r) => {
    const model = sliderModel().find((s) => s.key === r.dataset.slider);
    r.oninput = () => {
      const v = Number(r.value);
      r.style.setProperty("--p", `${((v - model.min) / (model.max - model.min)) * 100}%`);
      $(`#val-${model.key}`).innerHTML = `${v >= model.max ? "No limit" : model.fmt(v)} <small>of ${model.of}</small>`;
    };
    r.onchange = () => {
      clearTimeout(shareTimer);
      shareTimer = setTimeout(async () => {
        const next = { ...S.app.sharing };
        for (const s of sliderModel()) {
          const v = Number($(`[data-slider="${s.key}"]`).value);
          next[s.key] = v >= s.max ? null : v;
        }
        try { S.app = await invoke("set_sharing", { sharing: next }); toast("Sharing updated"); } catch (e) { fail(e); }
      }, 150);
    };
  });
}

// ----- add a device ------------------------------------------------------------

const ADD_KINDS = [
  ["app", "Weft app (laptop or phone)", "laptop", { role: "client", with_worker: true }],
  ["worker", "Command-line worker", "terminal", { role: "worker" }],
  ["phone", "Android with Termux", "phone", { role: "worker" }],
  ["controller", "Controller only", "bot", { role: "client" }],
];

function viewAdd() {
  if (!S.app.is_admin) return `<div class="empty"><h3>Only an admin can add devices</h3></div>`;
  const a = S.app;
  const addr = a.mode === "host" ? a.lan_address : (a.url || "").replace(/^https?:\/\//, "");
  const k = S.addKind;
  const kind = ADD_KINDS.find((x) => x[0] === k);
  const code = S.code && S.code.kind === k && S.code.expires_ms > Date.now() ? S.code : null;
  const c = code?.code;
  const how = {
    app: `<p class="hint">On the other computer, open Weft and choose <b>Join a network</b>. On an Android phone, install the <a href="#" data-x="apk">Weft app</a>. Then enter:</p>
          <dl class="kv"><dt>Address</dt><dd class="mono">${esc(addr)}</dd><dt>Code</dt><dd class="mono">${esc(c)}</dd></dl>
          <p class="hint" style="margin-top:14px">It shares its CPU and memory (on a phone, once you turn on <b>Share this phone</b>) and can run jobs. It can't add or remove devices.</p>`,
    worker: `<p class="hint">On the new computer, unpack the <a href="#" data-x="releases">command-line download</a> for its system, then run:</p><code class="codeline" data-copy>weft-worker --coordinator ${esc(addr)} --pair ${esc(c)}</code>
          <p class="hint">On the same Wi-Fi you can leave out <span class="mono">--coordinator</span>.</p>`,
    phone: `<p class="hint">Install <b>Termux</b> from F-Droid on the phone, open it, and paste this. It downloads the latest Weft for Android and pairs it:</p>
          <code class="codeline" data-copy>pkg install -y curl && curl -fsSL ${RELEASES}/weft-android-arm64.tar.gz | tar xz && cd weft-android-arm64 && bash packaging/termux/install.sh --binary ./weft-worker --coordinator ${esc(addr)} --pair ${esc(c)}</code>
          <p class="hint">Click the command to copy it, then send it to your phone. Afterwards set Termux's battery use to Unrestricted. Below 30% and not charging, the phone takes no new work.</p>`,
    controller: `<p class="hint">For the Weft phone app, or the CLI on another machine:</p><code class="codeline" data-copy>weft pair --url http://${esc(addr)} ${esc(c)}</code>
          <p class="hint">A controller runs and watches jobs but lends no compute.</p>`,
  }[k];
  return `<div class="toolbar"><div class="seg">${ADD_KINDS.map(([id, label, ic]) => `<button class="${k === id ? "on" : ""}" data-add="${id}">${icon(ic)}${label}</button>`).join("")}</div></div>
  <div class="grid2">
    <div class="box">${code
      ? `<div class="code-big"><div class="digits">${esc(c.slice(0, 3))} ${esc(c.slice(3))}</div><div class="exp">Valid until ${new Date(code.expires_ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</div></div>${how}
         <div class="actions" style="justify-content:flex-start"><button class="btn" data-x="code">${icon("redo")}New code</button></div>`
      : `<div class="empty" style="padding:44px 10px"><span class="bubble">${icon(kind[2])}</span><h3>${esc(kind[1])}</h3><p>Get a one-time code, then enter it on the new device.</p><button class="btn ink lg" data-x="code">Get a code</button></div>`}
    </div>
    <div class="box"><h3>Before you start</h3>
      <ul class="steps">
        <li><span class="bubble sm">${icon("wifi")}</span><span>The new device must reach <span class="mono">${esc(addr)}</span>: the same Wi-Fi, or a Tailscale address.</span></li>
        <li><span class="bubble sm">${icon("alert")}</span><span>If Windows asks whether Weft may use the network, allow it on private networks.</span></li>
        <li><span class="bubble sm">${icon("devices")}</span><span>New devices show up under <b>Devices</b> within a few seconds.</span></li>
      </ul>
    </div>
  </div>`;
}

// ----- storage: what Weft keeps on a device, and clearing it ------------------------

const CLEAN_NAMES = {
  workspaces: ["Finished job folders", "Files left by jobs that ended."],
  snapshots: ["Change snapshots", "Left over from interrupted jobs."],
  "box-packages": ["Linux box downloads", "Package files apt, npm and pip can download again."],
  "box-tmp": ["Linux box temp files", "The box's /tmp."],
};
const STORAGE = {}; // device id -> { items, note, busy, error }
const mbText = (mb) => (mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb} MB`);
const cleanApi = (id, body) => api("POST", `/api/devices/${encodeURIComponent(id)}/clean`, body);

function storageBox(id, auto) {
  return `<div class="box" data-storage="${esc(id)}" data-auto="${auto ? 1 : 0}"></div>`;
}

function storageInner(id) {
  const st = STORAGE[id];
  if (!st) return `<h3>Storage</h3><p class="hint">What Weft keeps here: finished job folders and caches.</p><button class="btn sm" data-clean="${esc(id)}|check">Check storage</button>`;
  if (st.busy && !st.items) return `<h3>Storage</h3><p class="hint">Measuring…</p>`;
  if (st.error) return `<h3>Storage</h3><p class="hint" style="color:var(--red)">${esc(st.error)}</p><button class="btn sm" data-clean="${esc(id)}|check">Try again</button>`;
  const rows = st.items.map((i) => {
    const [name, what] = CLEAN_NAMES[i.kind] || [i.kind, ""];
    const off = st.busy || i.in_use || i.mb === 0;
    return `<div class="toggle-row"><div class="t"><b>${esc(name)} · ${mbText(i.mb)}</b><span>${i.in_use ? "A job is using the Linux box right now." : esc(what)}</span></div>
      <button class="btn sm" data-clean="${esc(id)}|${esc(i.kind)}" ${off ? "disabled" : ""}>Clear</button></div>`;
  }).join("");
  const total = st.items.filter((i) => !i.in_use).reduce((n, i) => n + i.mb, 0);
  return `<h3>Storage</h3>${rows}
    <div class="drawer-actions" style="margin-top:12px"><button class="btn sm" data-clean="${esc(id)}|all" ${st.busy || total === 0 ? "disabled" : ""}>Clear all caches${total ? ` (${mbText(total)})` : ""}</button></div>
    ${st.note ? `<p class="hint">${esc(st.note)}</p>` : ""}
    <p class="hint">Running jobs and things you installed (like Claude Code in the Linux box) are never touched.</p>`;
}

function hydrateStorage() {
  $$("[data-storage]").forEach((el) => {
    const id = el.dataset.storage;
    el.innerHTML = storageInner(id);
    if (el.dataset.auto === "1" && !STORAGE[id]) scanStorage(id);
  });
}

async function scanStorage(id) {
  STORAGE[id] = { ...(STORAGE[id] || {}), busy: true };
  hydrateStorage();
  try {
    const r = await cleanApi(id, { kinds: [], dry_run: true });
    STORAGE[id] = { items: r.items, busy: false };
  } catch (e) { STORAGE[id] = { error: String(e?.message || e), busy: false }; }
  hydrateStorage();
}

function clearStorage(id, kind) {
  const st = STORAGE[id];
  if (!st?.items) return;
  const picked = kind === "all" ? st.items.filter((i) => !i.in_use) : st.items.filter((i) => i.kind === kind);
  const mb = picked.reduce((n, i) => n + i.mb, 0);
  confirmModal("Clear this cache?", `This frees about ${mbText(mb)}. Running jobs and things you installed are not touched.`, "Clear", async () => {
    STORAGE[id] = { ...st, busy: true, note: null };
    hydrateStorage();
    try {
      const r = await cleanApi(id, { kinds: picked.map((i) => i.kind), dry_run: false });
      STORAGE[id] = { items: r.items, busy: false, note: `Freed ${mbText(r.freed_mb)}${r.skipped?.length ? `. Skipped: ${r.skipped.join("; ")}` : ""}` };
    } catch (e) { STORAGE[id] = { ...st, busy: false, note: null }; fail(e); }
    hydrateStorage();
  });
}

// ----- drawer ------------------------------------------------------------------

function renderDrawer() {
  const d = $("#drawer");
  const f = S.focus;
  if (!f) { d.hidden = true; d.innerHTML = ""; d.dataset.for = ""; S.logs = null; return; }
  const item = f.type === "job" ? S.jobs.find((j) => j.id === f.id) : devById(f.id);
  if (!item) { S.focus = null; return renderDrawer(); }
  if (d.hidden || d.dataset.for !== f.id) {
    d.hidden = false;
    d.dataset.for = f.id;
    d.innerHTML = `<div id="drawer-info" style="display:contents"></div>${f.type === "job" ? `<div class="log-wrap"><h4 style="margin:4px 0 10px">Output</h4><div class="log" id="log"></div></div>` : ""}`;
    S.logs = f.type === "job" ? { id: f.id, after: null } : null;
    if (S.logs) pullLogs();
  }
  // Don't rebuild the drawer under a slider that is being dragged.
  if (document.activeElement?.matches("#drawer input[type=range]")) return;
  $("#drawer-info").innerHTML = f.type === "job" ? drawerJob(item) : drawerDevice(item);
  hydrateStorage();
  paintBars();
  bindRemoteMemory();
}

function drawerJob(j) {
  const active = !TERMINAL.has(j.state);
  return `<div class="drawer-head"><div class="grow"><h2>${esc(jobTitle(j))}</h2>${stateChip(j.state)}</div><button class="ghost-ic" data-act="close">${icon("x")}</button></div>
  <div class="drawer-body" style="flex:none">
    <div class="drawer-actions">
      ${j.state === "paused" ? `<button class="btn sm" data-act="resume">${icon("play")}Resume</button>` : ""}
      ${["running", "assigned"].includes(j.state) ? `<button class="btn sm" data-act="pause">${icon("pause")}Pause</button>` : ""}
      ${active ? `<button class="btn sm danger" data-act="cancel">${icon("stop")}Cancel</button>` : `<button class="btn sm" data-act="rerun">${icon("redo")}Run again</button>`}
    </div>
    <dl class="kv">
      <dt>Job ID</dt><dd class="mono">${esc(j.id)}</dd>
      <dt>Device</dt><dd>${esc(devName(j.device_id) || "–")}${j.attempt > 1 ? ` · attempt ${esc(j.attempt)}` : ""}</dd>
      <dt>${j.spec.kind.type === "agent" ? "Prompt" : "Runs"}</dt><dd class="mono">${esc(jobWhat(j))}</dd>
      ${j.pending_reason ? `<dt>Waiting</dt><dd>${esc(j.pending_reason)}</dd>` : ""}
      ${j.error ? `<dt>Error</dt><dd style="color:var(--red)">${esc(j.error)}</dd>` : ""}
      <dt>Memory</dt><dd>${j.mem_now_mb != null && MB ? esc(MB.jobLine(j)) : `${gb(j.spec.resources?.mem_mb || 0)} reserved${j.peak_mem_mb ? ` · peak ${gb(j.peak_mem_mb)}` : ""}`}</dd>
      <dt>Created</dt><dd>${time(j.created_ms)}</dd>
      <dt>Ran for</dt><dd>${j.started_ms ? dur((j.finished_ms || Date.now()) - j.started_ms) : "–"}</dd>
      ${j.exit_code != null ? `<dt>Exit code</dt><dd>${esc(j.exit_code)}</dd>` : ""}
    </dl>
  </div>`;
}

function drawerDevice(d) {
  const r = d.resources;
  const jobs = S.jobs.filter((j) => j.device_id === d.info.device_id && !TERMINAL.has(j.state));
  return `<div class="drawer-head"><div class="grow"><h2>${esc(d.info.name)}</h2>${deviceChip(d)}</div><button class="ghost-ic" data-act="close">${icon("x")}</button></div>
  <div class="drawer-body">
    ${S.app.is_admin ? `<div class="drawer-actions">
      ${d.draining ? `<button class="btn sm" data-act="undrain">${icon("play")}Accept work</button>` : `<button class="btn sm" data-act="drain">${icon("pause")}Stop new work</button>`}
      ${!d.online ? `<button class="btn sm danger" data-act="forget">${icon("trash")}Forget</button>` : ""}</div>` : ""}
    <dl class="kv">
      <dt>Hostname</dt><dd>${esc(d.info.hostname)}</dd>
      <dt>System</dt><dd>${esc(d.info.platform)} · ${esc(d.info.os_version)} · ${esc(d.info.arch)}</dd>
      <dt>CPU</dt><dd>${esc(r.cpu_cores)} cores · ${Math.round(r.cpu_usage)}% busy</dd>
      <dt>Memory</dt><dd>${gb(r.mem_available_mb)} free of ${gb(r.mem_total_mb)} · ${gb(d.schedulable_mb)} for jobs</dd>
      <dt>Disk</dt><dd>${gb(r.disk_available_mb)} free of ${gb(r.disk_total_mb)}</dd>
      ${r.battery ? `<dt>Battery</dt><dd>${Math.round(r.battery.percent)}%${r.battery.charging ? ", charging" : ""}</dd>` : ""}
      ${r.not_accepting_reason ? `<dt>Not sharing</dt><dd>${esc(r.not_accepting_reason)}</dd>` : ""}
      <dt>Agents</dt><dd>${d.info.agents.map((x) => `<span class="chip">${esc(x.kind)}</span>`).join(" ") || "–"}</dd>
      <dt>Last seen</dt><dd>${d.online ? "now" : ago(d.last_seen_ms)}</dd>
    </dl>
    ${d.online ? `<h4>Where memory goes</h4>${barHost(d)}${memJobLines(d)}${remoteMemory(d)}` : ""}
    ${S.app.is_admin && d.online ? storageBox(d.info.device_id, false) : ""}
    <h4>Running here</h4>
    ${jobs.length ? `<div class="list">${jobs.map((j) => jobRow(j, false)).join("")}</div>` : `<p class="hint">Nothing right now.</p>`}
  </div>`;
}

async function pullLogs() {
  const L = S.logs;
  if (!L) return;
  try {
    const chunks = await api("GET", `/api/jobs/${encodeURIComponent(L.id)}/logs${L.after == null ? "" : `?after=${L.after}`}`);
    const el = $("#log");
    if (S.logs !== L || !el || !chunks?.length) return;
    const stick = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    for (const c of chunks) {
      const span = document.createElement("span");
      span.className = c.stream;
      span.textContent = c.data;
      el.append(span);
      L.after = c.seq;
    }
    if (stick) el.scrollTop = el.scrollHeight;
  } catch { /* retried next tick */ }
}

async function act(what) {
  const f = S.focus;
  const item = f?.type === "job" ? S.jobs.find((j) => j.id === f.id) : f && devById(f.id);
  try {
    if (what === "close") { S.focus = null; renderDrawer(); return renderContent(true); }
    if (!item) return;
    if (["pause", "resume", "cancel"].includes(what)) await api("POST", `/api/jobs/${encodeURIComponent(item.id)}/${what}`);
    if (what === "rerun") { const j = await api("POST", "/api/jobs", item.spec); S.focus = { type: "job", id: j.id }; toast("Started again"); }
    if (what === "drain" || what === "undrain") await api("POST", `/api/devices/${encodeURIComponent(item.info.device_id)}/drain`, { drain: what === "drain" });
    if (what === "forget") {
      return confirmModal(`Forget ${item.info.name}?`, "It disappears from the list. If it comes back online with its token it reappears.", "Forget", async () => {
        await api("DELETE", `/api/devices/${encodeURIComponent(item.info.device_id)}`);
        S.focus = null;
        await tick(true);
      });
    }
    await tick(true);
  } catch (e) { fail(e); }
}

// ----- new job dialog --------------------------------------------------------------

function newJob(mode = "command") {
  if (!S.app.can_control) return;
  const online = S.devices.filter((d) => d.online);
  const agents = [...new Set([...online.flatMap((d) => d.info.agents.map((x) => x.kind)), "claude", "codex", "opencode", "gemini", "aider"])];
  const devices = `<option value="">Best device (most free memory)</option>` + online.map((d) => `<option value="${esc(d.info.device_id)}">${esc(d.info.name)} · ${gb(d.schedulable_mb)} free</option>`).join("");
  openModal(`<h2>New job</h2><p class="lede">Weft runs it on the device with the most room, or the one you pick.</p>
    <div class="seg" style="margin-bottom:18px"><button class="${mode === "command" ? "on" : ""}" data-newmode="command">${icon("terminal")}Command</button><button class="${mode === "agent" ? "on" : ""}" data-newmode="agent">${icon("bot")}Agent</button></div>
    <form id="job-form">${mode === "command" ? `
      <div class="field"><label>Command</label><textarea class="code" name="script" required placeholder="cargo test --release" spellcheck="false"></textarea></div>
      <div class="field"><label>Device</label><select name="device">${devices}</select></div>
      <div class="row2"><div class="field"><label>Memory to reserve (MB)</label><input name="mem" type="number" min="16" value="256"></div>
      <div class="field"><label>Time limit (seconds)</label><input name="timeout" type="number" min="1" placeholder="none"></div></div>` : `
      <div class="row2"><div class="field"><label>Agent</label><select name="agent">${agents.map((x) => `<option>${esc(x)}</option>`).join("")}</select></div>
      <div class="field"><label>Device</label><select name="device">${devices}</select></div></div>
      <div class="field"><label>Prompt</label><textarea name="prompt" required placeholder="Fix the failing tests and explain what was wrong"></textarea></div>
      <div class="row2"><div class="field"><label>Git repository (optional)</label><input name="repo" placeholder="https://github.com/you/app" spellcheck="false"></div>
      <div class="field"><label>Time limit (seconds)</label><input name="timeout" type="number" min="1" value="1800"></div></div>`}
      <div class="actions"><button type="button" class="btn" data-x="modal-close">Cancel</button><button class="btn ink" type="submit">${icon("play")}Run</button></div>
    </form>`);
  $("#job-form").onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    try {
      const job = mode === "agent"
        ? await api("POST", "/api/agents", { agent: f.agent, prompt: f.prompt, args: [], ...(f.device ? { device: f.device } : {}), ...(f.repo ? { repo: f.repo } : {}), ...(f.timeout ? { timeout_secs: Number(f.timeout) } : {}) })
        : await api("POST", "/api/jobs", { kind: { type: "shell", script: f.script }, resources: { mem_mb: Number(f.mem) || 256, cpu: 1 }, limits: f.timeout ? { timeout_secs: Number(f.timeout) } : {}, placement: f.device ? { device: f.device } : {}, workspace: { type: "isolated" } });
      closeModal();
      S.focus = { type: "job", id: job.id };
      if (S.view !== "home") S.view = "jobs";
      await tick(true);
      toast("Job started");
    } catch (err) { fail(err); }
  };
}

// ----- events --------------------------------------------------------------------------

function bindContent() {
  const q = $("#q");
  if (q) q.oninput = () => { S.q = q.value; renderContent(true); };
  const t = $("#compose");
  if (t) {
    t.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submitComposer(); } };
    t.oninput = () => { t.style.height = "auto"; t.style.height = Math.min(220, t.scrollHeight) + "px"; };
  }
  const ca = $("#c-agent");
  if (ca) ca.onchange = () => { S.composer.agent = ca.value; $("#compose").placeholder = `Ask ${ca.value} to do something…`; };
  const cd = $("#c-device");
  if (cd) cd.onchange = () => { S.composer.device = cd.value; };
  const send = $("#send");
  if (send) send.onclick = submitComposer;
  bindSliders();
  hydrateStorage();
}

document.addEventListener("click", async (e) => {
  const el = (sel) => e.target.closest(sel);
  if (el("[data-view]")) return go(el("[data-view]").dataset.view);
  if (el("[data-act]")) return act(el("[data-act]").dataset.act);
  if (el("[data-clean]")) {
    const [id, kind] = el("[data-clean]").dataset.clean.split("|");
    return kind === "check" ? scanStorage(id) : clearStorage(id, kind);
  }
  const cb = el("[data-sel]");
  if (cb) { const id = cb.dataset.sel; S.sel.has(id) ? S.sel.delete(id) : S.sel.add(id); return renderContent(true); }
  if (el("[data-sel-all]")) {
    const ids = $$("[data-sel]").map((x) => x.dataset.sel);
    const all = ids.every((id) => S.sel.has(id));
    ids.forEach((id) => (all ? S.sel.delete(id) : S.sel.add(id)));
    return renderContent(true);
  }
  const bulk = el("[data-bulk]")?.dataset.bulk;
  if (bulk) {
    if (bulk === "clear") { S.sel.clear(); return renderContent(true); }
    const ids = [...S.sel];
    const res = await Promise.allSettled(ids.map((id) => api("POST", `/api/jobs/${encodeURIComponent(id)}/${bulk}`)));
    const bad = res.filter((r) => r.status === "rejected").length;
    toast(bad ? `${ids.length - bad} done, ${bad} couldn't ${bulk}` : `${bulk === "cancel" ? "Cancelled" : bulk === "pause" ? "Paused" : "Resumed"} ${ids.length} job${ids.length === 1 ? "" : "s"}`, !!bad);
    S.sel.clear();
    return tick(true);
  }
  if (el("[data-jview]")) { S.jobsView = el("[data-jview]").dataset.jview; S.sel.clear(); return renderContent(true); }
  if (el("[data-filter]")) { S.filter = el("[data-filter]").dataset.filter; S.sel.clear(); return renderContent(true); }
  if (el("[data-add]")) { S.addKind = el("[data-add]").dataset.add; return renderContent(true); }
  if (el("[data-newmode]")) return newJob(el("[data-newmode]").dataset.newmode);
  if (el("[data-mode]")) {
    const keep = $("#compose")?.value || "";
    S.composer.mode = el("[data-mode]").dataset.mode;
    renderContent(true);
    $("#compose").value = keep;
    return $("#compose").focus();
  }
  const sugg = el("[data-sugg]")?.dataset.sugg;
  if (sugg) {
    if (sugg === "pause") return togglePause();
    if (sugg === "phone") { S.addKind = "phone"; return go("add"); }
    S.composer.mode = sugg === "tests" ? "command" : "agent";
    if (sugg === "review") S.composer.agent = "claude";
    renderContent(true);
    const t = $("#compose");
    t.value = sugg === "tests" ? "cargo test --workspace" : "Review the uncommitted changes in this repo and list anything risky.";
    t.focus();
    return t.setSelectionRange(t.value.length, t.value.length);
  }
  const row = el("[data-job], [data-device]");
  if (row) {
    S.focus = row.dataset.job ? { type: "job", id: row.dataset.job } : { type: "device", id: row.dataset.device };
    toggleMenu(false);
    renderDrawer();
    return renderContent(true);
  }
  const copy = el("[data-copy]");
  if (copy) {
    try { await navigator.clipboard.writeText(copy.textContent.trim()); toast("Copied"); } catch (err) { fail(err); }
    return;
  }
  const x = el("[data-x]")?.dataset.x;
  if (!x) return;
  if (x === "apk") { e.preventDefault(); return invoke("open_url", { url: `${REPO}/releases/latest` }).catch(() => toast(`${RELEASES}/weft-android.apk`)); }
  if (x === "releases") { e.preventDefault(); return invoke("open_url", { url: `${REPO}/releases/latest` }).catch(() => toast(`${REPO}/releases/latest`)); }
  if (x === "new") return newJob();
  if (x === "modal-close") return closeModal();
  if (x === "needs") { S.jobsView = "list"; S.filter = "failed"; return renderContent(true); }
  if (x === "shortcuts") { toggleMenu(false); return shortcuts(); }
  if (x === "fake") { toggleMenu(false); return toast("Accounts arrive with Weft Cloud. For now you're signed in on this computer."); }
  if (x === "theme") return toast("A light theme is on the way.");
  if (x === "toggle-pause") return togglePause();
  if (x === "host") {
    e.target.closest("button").disabled = true;
    try { S.app = await invoke("host_here", { name: null }); S.view = "add"; await tick(true); toast("Your Weft network is running. Add your other devices."); }
    catch (err) { fail(err); e.target.closest("button").disabled = false; }
    return;
  }
  if (x === "join-form") return renderOnboard("join");
  if (x === "onboard-back") return renderOnboard("choose");
  if (x === "code") {
    try { S.code = { ...(await api("POST", "/api/pair/code", ADD_KINDS.find((k) => k[0] === S.addKind)[3])), kind: S.addKind }; renderContent(true); } catch (err) { fail(err); }
    return;
  }
  if (x === "autostart") {
    try { S.autostart = await invoke("autostart_set", { enabled: !S.autostart }); renderContent(true); } catch (err) { fail(err); }
    return;
  }
  if (x === "leave") {
    return confirmModal("Leave this network?", S.app.mode === "host"
      ? "This computer stops hosting. Other devices lose their connection until you start it again; job history is kept."
      : "This computer stops sharing and forgets the network. You can join again with a new code.", "Leave", async () => {
      S.app = await invoke("leave");
      S.focus = null; S.jobs = []; S.devices = [];
      renderDrawer();
      await tick(true);
    });
  }
});

$("#profile").addEventListener("click", (e) => { if (!e.target.closest(".ghost-ic")) toggleMenu(); });
$("#side-new").addEventListener("click", () => newJob());

async function togglePause() {
  try {
    S.app = await invoke("set_sharing", { sharing: { ...S.app.sharing, paused: !S.app.sharing.paused } });
    toast(S.app.sharing.paused ? "Sharing paused" : "Sharing resumed");
    renderSide();
    renderContent(true);
  } catch (e) { fail(e); }
}

document.addEventListener("keydown", (e) => {
  const typing = e.target.matches("input, textarea, select");
  if (e.key === "Escape") {
    if (!$("#modal").hidden) return closeModal();
    if (!$("#profile-menu").hidden) return toggleMenu(false);
    if (S.focus) { S.focus = null; renderDrawer(); return renderContent(true); }
  }
  if (typing || !$("#modal").hidden || !S.app?.mode) return;
  const k = e.key.toLowerCase();
  if (k === "n" && S.app.can_control) { e.preventDefault(); newJob(); }
  else if (k === "/") { e.preventDefault(); if (S.view !== "jobs") go("jobs"); $("#q")?.focus(); }
  else if (k === "b" && S.view === "jobs") { S.jobsView = S.jobsView === "board" ? "list" : "board"; renderContent(true); }
  else if (k === "?") shortcuts();
  else if (["1", "2", "3", "4"].includes(k)) go(["home", "jobs", "devices", "computer"][Number(k) - 1]);
});

// ----- polling -----------------------------------------------------------------------

let busy = false;
async function tick(force = false) {
  if (busy && !force) return;
  busy = true;
  try {
    S.app = await invoke("state");
    if (!S.app.mode) {
      if ($("#onboard").hidden) renderOnboard();
      return;
    }
    if (!$("#onboard").hidden || $("#shell").hidden) {
      $("#onboard").hidden = true;
      $("#shell").hidden = false;
      try { S.autostart = await invoke("autostart_get"); } catch { /* unsupported */ }
      force = true;
    }
    if (S.app.can_control) {
      try {
        const [jobs, devices, cluster] = await Promise.all([api("GET", "/api/jobs?limit=500"), api("GET", "/api/devices"), api("GET", "/api/cluster")]);
        S.jobs = jobs.sort((a, b) => b.created_ms - a.created_ms);
        S.devices = devices.sort((a, b) => (b.online - a.online) || a.info.name.localeCompare(b.info.name));
        S.cluster = cluster;
        S.netError = null;
      } catch (e) { S.netError = String(e); }
    }
    if (S.view === "add" && !S.app.is_admin) S.view = "home";
    // First look at the data: if agents are already working, open on Loom.
    if (!S.loomAuto && S.app.can_control && S.jobs.length) {
      S.loomAuto = true;
      if (S.view === "home" && S.jobs.some((j) => j.spec.kind.type === "agent" && ["running", "assigned"].includes(j.state))) S.view = "loom";
    }
    renderSide();
    renderHead();
    renderContent(force);
    if (S.focus) renderDrawer();
    if (S.logs) pullLogs();
  } catch (e) {
    console.error(e);
  } finally {
    busy = false;
  }
}

tick(true);
setInterval(tick, 1500);
