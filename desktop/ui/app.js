// Weft desktop UI. Talks to the app (Rust) with `invoke`; the app forwards
// /api/... calls to the coordinator with its own token.

const { invoke } = window.__TAURI__.core;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const api = (method, path, body) => invoke("api", { method, path, body: body ?? null });

// ----- icons (24px strokes) ----------------------------------------------------

const P = {
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5"/>',
  jobs: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M7 9h10M7 13h10M7 17h6"/>',
  devices: '<rect x="2" y="4" width="14" height="10" rx="2"/><path d="M6 18h6M9 14v4"/><rect x="17" y="8" width="5" height="12" rx="1.5"/>',
  computer: '<rect x="4" y="4" width="16" height="16" rx="3"/><rect x="9" y="9" width="6" height="6" rx="1"/><path d="M9 1v3M15 1v3M9 20v3M15 20v3M1 9h3M1 15h3M20 9h3M20 15h3"/>',
  add: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  pause: '<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>',
  play: '<path d="M7 4.5v15a1 1 0 0 0 1.5.86l12-7.5a1 1 0 0 0 0-1.72l-12-7.5A1 1 0 0 0 7 4.5Z"/>',
  stop: '<rect x="5" y="5" width="14" height="14" rx="2"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8 12.5 2.8 2.8L16.5 9.5"/>',
  xc: '<circle cx="12" cy="12" r="9"/><path d="m15 9-6 6M9 9l6 6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  alert: '<path d="M12 3 2 20h20L12 3Z"/><path d="M12 10v4M12 17h.01"/>',
  spin: '<path d="M12 3a9 9 0 1 0 9 9"/>',
  dot: '<circle cx="12" cy="12" r="4" fill="currentColor"/>',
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
  battery: '<rect x="2" y="7" width="17" height="10" rx="2"/><path d="M22 11v2"/>',
};
const icon = (n, cls = "") => `<svg class="${cls}" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${P[n] || ""}</svg>`;
function paintIcons(root = document) {
  $$("[data-i]", root).forEach((el) => { el.outerHTML = icon(el.dataset.i); });
}

// ----- formatting ---------------------------------------------------------------

const gb = (mb) => (mb >= 1024 ? `${(mb / 1024).toFixed(mb >= 10240 ? 0 : 1)} GB` : `${Math.round(mb)} MB`);
function dur(ms) {
  if (ms == null || ms < 0) return "–";
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}
function ago(ms) {
  if (!ms) return "–";
  const d = Date.now() - ms;
  if (d < 60_000) return "just now";
  if (d < 3_600_000) return `${Math.floor(d / 60_000)} min ago`;
  if (d < 86_400_000) return `${Math.floor(d / 3_600_000)} h ago`;
  return new Date(ms).toLocaleDateString([], { month: "short", day: "numeric" });
}
const time = (ms) => (ms ? new Date(ms).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit" }) : "–");

// ----- state ----------------------------------------------------------------------

const S = {
  app: null,
  view: "overview",
  jobs: [],
  devices: [],
  cluster: null,
  netError: null,
  filter: "all",
  q: "",
  sel: new Set(),
  devSel: new Set(),
  focus: null, // { type: "job" | "device", id }
  logs: null, // { id, after }
  addKind: "app",
  code: null,
  autostart: false,
  sig: "",
};

const TERMINAL = new Set(["succeeded", "failed", "cancelled", "timed_out", "memory_exceeded"]);
const FILTERS = [
  ["all", "All", () => true],
  ["running", "Running", (j) => ["running", "assigned", "orphaned"].includes(j.state)],
  ["queued", "Queued", (j) => j.state === "queued"],
  ["paused", "Paused", (j) => j.state === "paused"],
  ["done", "Completed", (j) => j.state === "succeeded"],
  ["failed", "Failed", (j) => ["failed", "cancelled", "timed_out", "memory_exceeded"].includes(j.state)],
];

const STATE_PILL = {
  queued: ["slate", "clock", "Queued"],
  assigned: ["blue", "spin", "Starting"],
  running: ["orange", "spin", "Running"],
  paused: ["violet", "pause", "Paused"],
  orphaned: ["orange", "alert", "Device lost"],
  succeeded: ["green", "check", "Succeeded"],
  failed: ["red", "xc", "Failed"],
  cancelled: ["slate", "xc", "Cancelled"],
  timed_out: ["red", "clock", "Timed out"],
  memory_exceeded: ["red", "alert", "Out of memory"],
};
function statePill(state) {
  const [c, i, label] = STATE_PILL[state] || ["slate", "dot", state];
  return `<span class="pill ${c}">${icon(i, i === "spin" ? "spin" : "")}${label}</span>`;
}

function devicePill(d) {
  if (!d.online) return `<span class="pill slate">${icon("dot")}Offline</span>`;
  if (d.draining) return `<span class="pill violet">${icon("pause")}Draining</span>`;
  if (!d.resources.accepting) return `<span class="pill orange" title="${esc(d.resources.not_accepting_reason)}">${icon("alert")}Not sharing</span>`;
  return `<span class="pill green">${icon("check")}Online</span>`;
}

const devName = (id) => S.devices.find((d) => d.info.device_id === id)?.info.name;
const myDeviceId = () => S.app?.worker?.device_id;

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
function jobKindLabel(j) {
  const k = j.spec.kind;
  return k.type === "agent" ? `Agent · ${k.agent}` : k.type === "shell" ? "Shell" : "Command";
}

// ----- toasts and modals --------------------------------------------------------------

function toast(msg, err = false) {
  const el = document.createElement("div");
  el.className = "toast" + (err ? " err" : "");
  el.textContent = msg;
  $("#toasts").append(el);
  setTimeout(() => el.remove(), err ? 6000 : 3500);
}
const fail = (e) => toast(String(e?.message || e), true);

function openModal(html) {
  const m = $("#modal");
  m.innerHTML = `<div class="modal">${html}</div>`;
  m.hidden = false;
  paintIcons(m);
  setTimeout(() => $("input, textarea", m)?.focus(), 30);
}
function closeModal() {
  $("#modal").hidden = true;
  $("#modal").innerHTML = "";
}
$("#modal").addEventListener("mousedown", (e) => { if (e.target.id === "modal") closeModal(); });

function confirmModal(title, text, okLabel, onOk, danger = true) {
  openModal(`<h2>${esc(title)}</h2><p class="lede">${esc(text)}</p>
    <div class="actions"><button class="btn" data-x="cancel">Cancel</button><button class="btn ${danger ? "danger" : "grad"}" data-x="ok">${esc(okLabel)}</button></div>`);
  $('[data-x="cancel"]').onclick = closeModal;
  $('[data-x="ok"]').onclick = async () => { closeModal(); try { await onOk(); } catch (e) { fail(e); } };
}

// ----- onboarding ----------------------------------------------------------------------

function renderOnboard(step = "choose") {
  $("#shell").hidden = true;
  const ob = $("#onboard");
  ob.hidden = false;
  const head = `<div class="logo"><svg viewBox="0 0 32 32"><path d="M8 11h16M8 16h16M8 21h16M12 7v18M20 7v18"/></svg></div>`;
  if (step === "choose") {
    ob.innerHTML = `<div class="ob">${head}
      <h1>Welcome to Weft</h1>
      <p class="page-sub">Your laptops, desktops and phone, working as one computer. Agents and jobs run wherever there is room, and you choose how much of this machine to share.</p>
      <div class="choices">
        <button class="choice" data-x="host"><div class="ic">${icon("server")}</div><h3>Start a network here</h3><p>This computer keeps track of your devices and jobs. Pick this on the machine that is on the most, like your desktop.</p></button>
        <button class="choice alt" data-x="join"><div class="ic">${icon("wifi")}</div><h3>Join a network</h3><p>Already running Weft on another computer? Get a code from it under <b>Add a device</b> and enter it here.</p></button>
      </div></div>`;
    $('[data-x="host"]', ob).onclick = async (e) => {
      e.currentTarget.disabled = true;
      try { S.app = await invoke("host_here", { name: null }); S.view = "add"; await tick(true); toast("Your Weft network is running. Add your other devices."); }
      catch (err) { fail(err); e.currentTarget.disabled = false; }
    };
    $('[data-x="join"]', ob).onclick = () => renderOnboard("join");
    return;
  }
  ob.innerHTML = `<div class="ob" style="max-width:640px">${head}
    <h1>Join a network</h1>
    <p class="page-sub">On the computer running Weft, open <b>Add a device</b>, choose <b>Laptop with the Weft app</b>, and enter what it shows.</p>
    <form class="ob-form" id="join-form">
      <div class="field"><label>Address</label><input name="address" placeholder="192.168.1.20:7070, or leave empty to search this Wi-Fi" autocomplete="off" spellcheck="false"></div>
      <div class="row2">
        <div class="field"><label>Code</label><input name="code" placeholder="123 456" inputmode="numeric" autocomplete="off" required style="font-size:20px;letter-spacing:.12em;font-weight:600"></div>
        <div class="field"><label>Name for this computer</label><input name="name" placeholder="${esc(S.app?.machine?.hostname || "")}" autocomplete="off"></div>
      </div>
      <div class="actions"><button type="button" class="btn big" data-x="back">Back</button><button class="btn grad big" type="submit">Join network</button></div>
    </form></div>`;
  $('[data-x="back"]', ob).onclick = () => renderOnboard("choose");
  $("#join-form").onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const btn = $('button[type="submit"]', e.target);
    btn.disabled = true;
    btn.textContent = f.address.trim() ? "Joining…" : "Searching this Wi-Fi…";
    try {
      S.app = await invoke("join", { address: f.address, code: f.code, name: f.name || null });
      S.view = "overview";
      await tick(true);
      toast("Joined. This computer is now sharing with your network.");
    } catch (err) {
      fail(err);
      btn.disabled = false;
      btn.textContent = "Join network";
    }
  };
}

// ----- chrome --------------------------------------------------------------------

const VIEWS = [
  ["overview", "Overview", "home"],
  ["jobs", "Jobs", "jobs"],
  ["devices", "Devices", "devices"],
  ["computer", "This computer", "computer"],
];

function renderChrome() {
  const a = S.app;
  const running = S.jobs.filter((j) => j.state === "running").length;
  const railViews = [...VIEWS.slice(0, 3), ...(a.is_admin ? [["add", "Add a device", "add"]] : [])];
  $("#rail").innerHTML = railViews
    .map(([id, label, ic]) => `<button class="rail-btn ${S.view === id ? "on" : ""}" data-view="${id}" title="${label}">${icon(ic)}${id === "jobs" && running ? `<span class="badge">${running}</span>` : ""}</button>`)
    .join("");
  $("#rail-foot").innerHTML = `<button class="rail-btn ${S.view === "computer" ? "on" : ""}" data-view="computer" title="This computer">${icon("computer")}</button>`;
  $("#tabs").innerHTML = VIEWS.map(([id, label]) => `<button class="tab ${S.view === id ? "on" : ""}" data-view="${id}">${label}</button>`).join("");

  const w = a.worker;
  const ok = !S.netError && (!w || w.state === "connected");
  $("#net-dot").className = "net-dot " + (ok ? "ok" : "warn");
  $("#net-name").textContent = a.mode === "host" ? `${a.name}'s network` : "Weft network";
  $("#net-sub").textContent =
    S.netError ? `Can't reach the coordinator` :
    a.mode === "host" ? `Hosting on ${a.lan_address || "this computer"}` :
    `Joined ${(a.url || "").replace(/^https?:\/\//, "")}${w && w.state !== "connected" ? ` · ${w.state}` : ""}`;
  $("#new-job").disabled = !a.can_control;
}

document.addEventListener("click", (e) => {
  const v = e.target.closest("[data-view]");
  if (v) { go(v.dataset.view); }
});

function go(view) {
  if (S.view !== view) {
    S.view = view;
    S.sel.clear();
    S.devSel.clear();
  }
  renderChrome();
  renderContent(true);
}

// ----- content -------------------------------------------------------------------

function renderContent(force) {
  if (!S.app?.mode) return;
  const c = $("#content");
  // Views with live inputs only refresh their numbers between full renders.
  if (!force && S.view === "computer") return updateComputerLive();
  if (!force && S.view === "add") return;
  const sig = JSON.stringify([S.view, S.filter, S.q, [...S.sel], [...S.devSel], S.focus, S.jobs, S.devices, S.cluster, S.app, S.netError]);
  if (!force && sig === S.sig) return;
  S.sig = sig;
  const html = { overview: viewOverview, jobs: viewJobs, devices: viewDevices, computer: viewComputer, add: viewAdd }[S.view]();
  c.innerHTML = html;
  paintIcons(c);
  bindContent();
  if (S.focus) renderDrawer();
}

function noControl() {
  return `<div class="empty"><div class="big-ic">${icon("computer")}</div><h3>This computer only shares</h3>
    <p>It joined with a worker-only code, so it can lend its CPU and memory but not see or run jobs. To control the network from here, join again with a <b>Laptop with the Weft app</b> code.</p>
    <button class="btn" data-view="computer">This computer</button></div>`;
}

function viewOverview() {
  const a = S.app;
  if (!a.can_control) return `<div class="page-head"><div><h1>Overview</h1></div></div>${heroComputer()}${noControl()}`;
  const c = S.cluster || {};
  const online = S.devices.filter((d) => d.online);
  const free = online.reduce((s, d) => s + d.resources.mem_available_mb, 0);
  const total = online.reduce((s, d) => s + d.resources.mem_total_mb, 0);
  const cores = online.reduce((s, d) => s + d.resources.cpu_cores, 0);
  const running = S.jobs.filter((j) => ["running", "assigned"].includes(j.state)).length;
  const queued = S.jobs.filter((j) => j.state === "queued").length;
  const paused = S.jobs.filter((j) => j.state === "paused").length;
  const recent = S.jobs.slice(0, 7);
  return `
  <div class="page-head"><div><h1>Overview</h1><div class="page-sub">${online.length} of ${S.devices.length} devices online · ${cores} cores working together</div></div></div>
  <div class="stats">
    <div class="stat"><div class="k">${icon("devices")}Devices online</div><div class="v">${online.length}<small>/ ${S.devices.length}</small></div><div class="f">${S.devices.filter((d) => d.online && !d.resources.accepting).length} not taking work</div></div>
    <div class="stat g2"><div class="k">${icon("mem")}Free memory</div><div class="v">${gb(free).split(" ")[0]}<small>${gb(free).split(" ")[1]}</small></div><div class="f">of ${gb(total)} across the network</div></div>
    <div class="stat g3"><div class="k">${icon("bolt")}Running</div><div class="v">${running}</div><div class="f">${queued} queued · ${paused} paused</div></div>
    <div class="stat g4"><div class="k">${icon("check")}Finished</div><div class="v">${c.jobs_finished ?? 0}</div><div class="f">${S.jobs.filter((j) => ["failed", "timed_out", "memory_exceeded"].includes(j.state)).length} failed recently</div></div>
  </div>
  <div class="grid2">
    <div class="card"><div class="card-head"><h2>Recent jobs</h2><button class="btn small" data-view="jobs">See all</button></div>
      ${recent.length ? `<table class="table"><tbody>${recent.map((j) => `<tr data-job="${j.id}" class="${S.focus?.id === j.id ? "focus" : ""}">
        <td><span class="strong what" style="max-width:260px;display:inline-block;vertical-align:middle">${esc(jobTitle(j))}</span><span class="sub">${esc(devName(j.device_id) || "Waiting for a device")} · ${ago(j.created_ms)}</span></td>
        <td style="text-align:right">${statePill(j.state)}</td></tr>`).join("")}</tbody></table>`
      : `<div class="empty" style="padding:40px 10px"><p>No jobs yet.</p><button class="btn grad" data-x="new">${icon("plus")}Run your first job</button></div>`}
    </div>
    <div class="card"><div class="card-head"><h2>Devices</h2><button class="btn small" data-view="devices">See all</button></div>
      <table class="table"><tbody>${S.devices.slice(0, 7).map((d) => {
        const r = d.resources;
        const used = r.mem_total_mb ? 1 - r.mem_available_mb / r.mem_total_mb : 0;
        return `<tr data-device="${d.info.device_id}"><td><span class="strong">${esc(d.info.name)}</span><span class="sub">${esc(d.info.platform)} · ${d.running_jobs.length} job${d.running_jobs.length === 1 ? "" : "s"}</span></td>
          <td>${d.online ? `<span class="bar ${used > .85 ? "" : "green"}"><i style="width:${Math.round(used * 100)}%"></i></span>` : ""}</td>
          <td style="text-align:right">${devicePill(d)}</td></tr>`;
      }).join("")}</tbody></table>
    </div>
  </div>`;
}

function viewJobs() {
  if (!S.app.can_control) return `<div class="page-head"><div><h1>Jobs</h1></div></div>${noControl()}`;
  const q = S.q.trim().toLowerCase();
  const pred = FILTERS.find((f) => f[0] === S.filter)[2];
  const list = S.jobs.filter(pred).filter((j) => !q || `${j.id} ${jobTitle(j)} ${jobWhat(j)} ${devName(j.device_id) || ""}`.toLowerCase().includes(q));
  const allSel = list.length > 0 && list.every((j) => S.sel.has(j.id));
  const someSel = list.some((j) => S.sel.has(j.id));
  const counts = Object.fromEntries(FILTERS.map(([id, , p]) => [id, S.jobs.filter(p).length]));
  const rows = list.map((j) => {
    const started = j.started_ms;
    const runFor = started ? dur((j.finished_ms || Date.now()) - started) : null;
    return `<tr data-job="${j.id}" class="${S.sel.has(j.id) ? "sel" : ""} ${S.focus?.id === j.id ? "focus" : ""}">
      <td class="chk"><div class="cb ${S.sel.has(j.id) ? "on" : ""}" data-sel="${j.id}"></div></td>
      <td class="id mono">${j.id}</td>
      <td><span class="strong what" style="display:inline-block;max-width:380px;vertical-align:bottom">${esc(jobTitle(j))}</span><span class="sub">${esc(jobKindLabel(j))}${j.attempt > 1 ? ` · attempt ${j.attempt}` : ""}</span></td>
      <td>${j.device_id ? `<span class="strong">${esc(devName(j.device_id) || j.device_id)}</span>` : `<span class="dim" title="${esc(j.pending_reason)}">${esc((j.pending_reason || "Waiting").slice(0, 34))}${(j.pending_reason || "").length > 34 ? "…" : ""}</span>`}</td>
      <td>${statePill(j.state)}</td>
      <td class="num">${gb(j.spec.resources?.mem_mb || 0)}${j.peak_mem_mb ? `<span class="sub">peak ${gb(j.peak_mem_mb)}</span>` : ""}</td>
      <td class="num">${runFor ? runFor : "–"}<span class="sub">${ago(j.created_ms)}</span></td>
    </tr>`;
  }).join("");
  const selected = S.jobs.filter((j) => S.sel.has(j.id));
  return `
  <div class="page-head"><div><h1>Jobs</h1><div class="page-sub">Everything your devices have run, or are running now.</div></div></div>
  <div class="toolbar">
    <div class="seg">${FILTERS.map(([id, label]) => `<button class="${S.filter === id ? "on" : ""}" data-filter="${id}">${label}${counts[id] ? ` <span class="n">${counts[id]}</span>` : ""}</button>`).join("")}</div>
    <label class="search">${icon("search")}<input id="q" placeholder="Search jobs" value="${esc(S.q)}" spellcheck="false"></label>
  </div>
  ${list.length ? `<table class="table">
    <thead><tr><th class="chk"><div class="cb ${allSel ? "on" : someSel ? "part" : ""}" data-sel-all></div></th><th>Job ID</th><th>What</th><th>Device</th><th>Status</th><th>Memory</th><th>Time</th></tr></thead>
    <tbody>${rows}</tbody></table>`
  : `<div class="empty"><div class="big-ic">${icon("jobs")}</div><h3>${S.jobs.length ? "Nothing matches" : "No jobs yet"}</h3><p>${S.jobs.length ? "Try another filter or search." : "Run a command or an agent, and Weft places it on the device with the most room."}</p>${S.jobs.length ? "" : `<button class="btn grad big" data-x="new">${icon("plus")}New job</button>`}</div>`}
  ${selected.length ? `<div class="bulk"><span class="count">${selected.length} selected</span>
    <button class="btn small" data-bulk="pause">${icon("pause")}Pause</button>
    <button class="btn small" data-bulk="resume">${icon("play")}Resume</button>
    <button class="btn small danger" data-bulk="cancel">${icon("stop")}Cancel</button>
    <button class="icon-btn" data-bulk="clear" title="Clear selection">${icon("x")}</button></div>` : ""}`;
}

function viewDevices() {
  if (!S.app.can_control) return `<div class="page-head"><div><h1>Devices</h1></div></div>${noControl()}`;
  const me = myDeviceId();
  const admin = S.app.is_admin;
  const allSel = S.devices.length > 0 && S.devices.every((d) => S.devSel.has(d.info.device_id));
  const rows = S.devices.map((d) => {
    const r = d.resources;
    const id = d.info.device_id;
    const memUsed = r.mem_total_mb ? 1 - r.mem_available_mb / r.mem_total_mb : 0;
    const bat = r.battery ? `${Math.round(r.battery.percent)}%${r.battery.charging ? " ⚡" : ""}` : "–";
    return `<tr data-device="${id}" class="${S.devSel.has(id) ? "sel" : ""} ${S.focus?.id === id ? "focus" : ""}">
      ${admin ? `<td class="chk"><div class="cb ${S.devSel.has(id) ? "on" : ""}" data-dsel="${id}"></div></td>` : ""}
      <td><span class="strong">${esc(d.info.name)}</span>${id === me ? ` <span class="chip" style="margin-left:6px">This computer</span>` : ""}<span class="sub" style="max-width:300px;overflow:hidden;text-overflow:ellipsis">${esc(d.info.hostname)} · ${esc(d.info.os_version)}</span></td>
      <td>${esc(d.info.platform)}<span class="sub">${esc(d.info.arch)}</span></td>
      <td>${devicePill(d)}</td>
      <td class="num">${d.online ? `<span class="bar blue"><i style="width:${Math.round(r.cpu_usage)}%"></i></span>${Math.round(r.cpu_usage)}%` : "–"}<span class="sub">${r.cpu_cores} cores</span></td>
      <td class="num">${d.online ? `<span class="bar ${memUsed > .85 ? "" : "green"}"><i style="width:${Math.round(memUsed * 100)}%"></i></span>${gb(r.mem_available_mb)} free` : "–"}<span class="sub">of ${gb(r.mem_total_mb)} · ${gb(d.schedulable_mb)} for jobs</span></td>
      <td class="num">${d.running_jobs.length}<span class="sub">max ${d.info.max_concurrent_jobs}</span></td>
      <td class="num">${bat}</td>
      <td>${d.info.agents.slice(0, 2).map((a) => `<span class="chip">${esc(a.kind)}</span>`).join("")}${d.info.agents.length > 2 ? `<span class="chip" title="${esc(d.info.agents.slice(2).map((a) => a.kind).join(", "))}">+${d.info.agents.length - 2}</span>` : ""}${d.info.agents.length ? "" : `<span class="dim">–</span>`}</td>
    </tr>`;
  }).join("");
  const selected = S.devices.filter((d) => S.devSel.has(d.info.device_id));
  return `
  <div class="page-head"><div><h1>Devices</h1><div class="page-sub">Every computer and phone lending its CPU and memory.</div></div><div class="spacer"></div>
    ${admin ? `<button class="btn" data-view="add">${icon("plus")}Add a device</button>` : ""}</div>
  ${S.devices.length ? `<table class="table"><thead><tr>${admin ? `<th class="chk"><div class="cb ${allSel ? "on" : selected.length ? "part" : ""}" data-dsel-all></div></th>` : ""}
    <th>Device</th><th>Platform</th><th>Status</th><th>CPU</th><th>Memory</th><th>Jobs</th><th>Battery</th><th>Agents</th></tr></thead>
    <tbody>${rows}</tbody></table>`
  : `<div class="empty"><div class="big-ic">${icon("devices")}</div><h3>No devices yet</h3><p>Add your laptop or phone to start sharing work.</p></div>`}
  ${selected.length ? `<div class="bulk"><span class="count">${selected.length} selected</span>
    <button class="btn small" data-dbulk="drain">${icon("pause")}Stop new work</button>
    <button class="btn small" data-dbulk="undrain">${icon("play")}Accept work</button>
    <button class="icon-btn" data-dbulk="clear" title="Clear selection">${icon("x")}</button></div>` : ""}`;
}

// ----- this computer --------------------------------------------------------------

function heroComputer() {
  const a = S.app;
  const w = a.worker;
  let title, text, ic;
  if (!w) { title = "Not sharing"; text = "This computer controls the network but does not lend its CPU or memory."; ic = "computer"; }
  else if (a.sharing.paused) { title = "Sharing is paused"; text = "Running jobs finish; no new work comes here until you resume."; ic = "pause"; }
  else if (w.state === "connected") { title = "Sharing with your network"; text = `${w.running_jobs} job${w.running_jobs === 1 ? "" : "s"} running here, using ${gb(w.jobs_mem_mb)}.`; ic = "bolt"; }
  else { title = w.state === "failed" ? "Sharing stopped" : "Connecting…"; text = w.error || `The worker is ${w.state}.`; ic = "wifi"; }
  return `<div class="hero"><div class="hero-ic">${icon(ic)}</div><div class="grow"><h2 id="hero-title">${esc(title)}</h2><p id="hero-text">${esc(text)}</p></div>
    ${w ? `<button class="btn big ${a.sharing.paused ? "grad" : ""}" data-x="toggle-pause">${icon(a.sharing.paused ? "play" : "pause")}${a.sharing.paused ? "Resume sharing" : "Pause sharing"}</button>` : ""}</div>`;
}

function sliderModel() {
  const m = S.app.machine;
  const s = S.app.sharing;
  return [
    { key: "mem_mb", label: "Memory", ic: "mem", min: 512, max: Math.max(1024, m.mem_total_mb), step: 256, val: s.mem_mb, fmt: (v) => gb(v), of: gb(m.mem_total_mb), hint: "Jobs together never use more than this. Weft also keeps some memory free for you." },
    { key: "cpus", label: "CPU cores", ic: "cpu", min: 1, max: Math.max(1, m.cpu_cores), step: 1, val: s.cpus, fmt: (v) => `${v} core${v == 1 ? "" : "s"}`, of: `${m.cpu_cores} cores`, hint: "How many cores Weft's jobs may reserve at once." },
    { key: "disk_mb", label: "Disk", ic: "disk", min: 1024, max: Math.max(2048, Math.min(m.disk_total_mb, 512 * 1024)), step: 1024, val: s.disk_mb, fmt: (v) => gb(v), of: gb(m.disk_total_mb), hint: "Space for job workspaces. Old workspaces are cleaned up after a day." },
  ];
}

function viewComputer() {
  const a = S.app;
  const w = a.worker;
  const sliders = sliderModel().map((s) => {
    const v = s.val ?? s.max;
    const p = ((v - s.min) / (s.max - s.min)) * 100;
    return `<div class="slider-row"><div class="slider-top"><span class="lbl">${icon(s.ic)}${s.label}</span>
      <span class="val" id="val-${s.key}">${s.val == null ? "No limit" : s.fmt(v)} <small>of ${s.of}</small></span></div>
      <input type="range" data-slider="${s.key}" min="${s.min}" max="${s.max}" step="${s.step}" value="${v}" style="--p:${p}%" ${w ? "" : "disabled"}>
      <div class="slider-hint">${s.hint}</div></div>`;
  }).join("");
  const addr = a.mode === "host" ? a.lan_address : (a.url || "").replace(/^https?:\/\//, "");
  return `
  <div class="page-head"><div><h1>This computer</h1><div class="page-sub">${esc(a.name)} · ${esc(a.machine.platform)} · ${a.machine.cpu_cores} cores · ${gb(a.machine.mem_total_mb)}</div></div></div>
  ${a.error ? `<div class="card" style="box-shadow:inset 0 0 0 1px rgba(255,107,107,.4);margin-bottom:18px"><b>Something went wrong.</b> <span class="dim">${esc(a.error)}</span></div>` : ""}
  ${heroComputer()}
  <div class="grid2">
    <div class="card"><div class="card-head"><h2>How much to share</h2></div>${sliders}</div>
    <div>
      <div class="card"><div class="card-head"><h2>Network</h2></div>
        <dl class="kv">
          <dt>Role</dt><dd>${a.mode === "host" ? "Hosting the network" : "Joined a network"}${a.is_admin ? " · admin" : a.can_control ? " · can run jobs" : " · shares only"}</dd>
          <dt>${a.mode === "host" ? "Others join at" : "Coordinator"}</dt><dd class="mono">${esc(addr || "–")}</dd>
          <dt>Worker</dt><dd id="live-worker">${esc(w ? w.state : "off")}</dd>
          <dt>Device ID</dt><dd class="mono">${esc(w?.device_id || "–")}</dd>
          <dt>Version</dt><dd>${esc(a.version)}</dd>
        </dl>
      </div>
      <div class="card">
        <div class="toggle-row"><div class="t"><b>Start Weft when I sign in</b><span>Shares in the background from the tray.</span></div><button class="switch ${S.autostart ? "on" : ""}" data-x="autostart"></button></div>
        <div class="toggle-row"><div class="t"><b>Leave this network</b><span>Stops sharing and forgets the network. Jobs here are stopped.</span></div><button class="btn danger" data-x="leave">${icon("logout")}Leave</button></div>
      </div>
    </div>
  </div>`;
}

function updateComputerLive() {
  const w = S.app.worker;
  const el = $("#live-worker");
  if (el) el.textContent = w ? w.state : "off";
  const hero = $(".hero");
  if (hero && !document.activeElement?.matches("input[type=range]")) {
    const tmp = document.createElement("div");
    tmp.innerHTML = heroComputer();
    hero.replaceWith(tmp.firstElementChild);
    bindHero();
  }
}

let shareTimer;
function bindSliders() {
  $$("[data-slider]").forEach((r) => {
    const model = sliderModel().find((s) => s.key === r.dataset.slider);
    const show = () => {
      const v = Number(r.value);
      r.style.setProperty("--p", `${((v - model.min) / (model.max - model.min)) * 100}%`);
      $(`#val-${model.key}`).innerHTML = `${v >= model.max ? "No limit" : model.fmt(v)} <small>of ${model.of}</small>`;
    };
    r.oninput = show;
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

function bindHero() {
  const b = $('[data-x="toggle-pause"]');
  if (b) b.onclick = async () => {
    try {
      S.app = await invoke("set_sharing", { sharing: { ...S.app.sharing, paused: !S.app.sharing.paused } });
      renderContent(true);
    } catch (e) { fail(e); }
  };
}

// ----- add a device ------------------------------------------------------------

const ADD_KINDS = [
  ["app", "Laptop with the Weft app", "laptop", { role: "client", with_worker: true }],
  ["worker", "Command-line worker", "terminal", { role: "worker" }],
  ["phone", "Android phone", "phone", { role: "worker" }],
  ["controller", "Controller only", "bot", { role: "client" }],
];

function viewAdd() {
  if (!S.app.is_admin) return `<div class="empty"><h3>Only an admin can add devices</h3></div>`;
  const a = S.app;
  const addr = a.mode === "host" ? a.lan_address : (a.url || "").replace(/^https?:\/\//, "");
  const k = S.addKind;
  const code = S.code && S.code.kind === k && S.code.expires_ms > Date.now() ? S.code : null;
  const c = code?.code;
  const how = {
    app: `<p class="hint">On the other computer, install and open Weft, choose <b>Join a network</b>, and enter:</p>
          <dl class="kv" style="margin:14px 0 0"><dt>Address</dt><dd class="mono">${esc(addr)}</dd><dt>Code</dt><dd class="mono">${c}</dd></dl>
          <p class="hint" style="margin-top:16px">It joins as a device that shares its CPU and memory, and as a controller that can run jobs. It cannot add or remove devices.</p>`,
    worker: `<p class="hint">On the new computer (Linux, macOS or Windows), run:</p><code class="codeline">weft-worker --coordinator ${esc(addr)} --pair ${c}</code>
          <p class="hint" style="margin-top:14px">On the same Wi-Fi you can leave out <code>--coordinator</code>. This device can only run jobs, never control the network.</p>`,
    phone: `<p class="hint">In Termux on the phone, after unpacking <code>weft-android-arm64.tar.gz</code>:</p>
          <code class="codeline">bash packaging/termux/install.sh --binary ./weft-worker --coordinator ${esc(addr)} --pair ${c}</code>
          <p class="hint" style="margin-top:14px">Then set Termux's battery use to Unrestricted. Below 30% battery and not charging, the phone takes no new work.</p>`,
    controller: `<p class="hint">For the Weft phone app, or the CLI on another machine:</p><code class="codeline">weft pair --url http://${esc(addr)} ${c}</code>
          <p class="hint" style="margin-top:14px">A controller can run and watch jobs but lends no compute, and cannot add or remove devices.</p>`,
  }[k];
  return `
  <div class="page-head"><div><h1>Add a device</h1><div class="page-sub">Codes work once, for ten minutes. Other devices reach this network at <span class="mono">${esc(addr)}</span>.</div></div></div>
  <div class="toolbar"><div class="seg">${ADD_KINDS.map(([id, label, ic]) => `<button class="${k === id ? "on" : ""}" data-add="${id}">${icon(ic)}${label}</button>`).join("")}</div></div>
  <div class="grid2">
    <div class="card">
      ${code ? `<div class="code-big"><span>${c.slice(0, 3)} ${c.slice(3)}</span></div>${how}
        <div class="actions" style="justify-content:flex-start"><button class="btn" data-x="code">${icon("redo")}New code</button><span class="hint" style="align-self:center">Valid until ${new Date(code.expires_ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span></div>`
      : `<div class="empty" style="padding:50px 10px"><div class="big-ic">${icon(ADD_KINDS.find((x) => x[0] === k)[2])}</div><h3>${esc(ADD_KINDS.find((x) => x[0] === k)[1])}</h3>
          <p>Get a one-time code, then enter it on the new device.</p><button class="btn grad big" data-x="code">Get a code</button></div>`}
    </div>
    <div class="card"><div class="card-head"><h2>Before you start</h2></div>
      <dl class="kv" style="grid-template-columns:1fr">
        <dd>${icon("wifi")} The new device must reach <span class="mono">${esc(addr)}</span>: the same Wi-Fi, or a Tailscale address.</dd>
        <dd>${icon("alert")} If Windows asks whether Weft may use the network, allow it on private networks.</dd>
        <dd>${icon("devices")} New devices show up under <b>Devices</b> within a few seconds.</dd>
      </dl>
    </div>
  </div>`;
}

// ----- drawer ------------------------------------------------------------------

function renderDrawer() {
  const d = $("#drawer");
  const f = S.focus;
  if (!f) { d.hidden = true; d.innerHTML = ""; S.logs = null; return; }
  const item = f.type === "job" ? S.jobs.find((j) => j.id === f.id) : S.devices.find((x) => x.info.device_id === f.id);
  if (!item) { S.focus = null; return renderDrawer(); }
  if (d.hidden || d.dataset.for !== f.id) {
    d.hidden = false;
    d.dataset.for = f.id;
    d.innerHTML = `<div id="drawer-info"></div>${f.type === "job" ? `<div style="padding:0 26px 26px;flex:1;min-height:0;display:flex;flex-direction:column"><h2 style="font-size:16px">Output</h2><div class="log" id="log"></div></div>` : ""}`;
    if (f.type === "job") { S.logs = { id: f.id, after: null }; pullLogs(); }
  }
  $("#drawer-info").innerHTML = f.type === "job" ? drawerJob(item) : drawerDevice(item);
  paintIcons(d);
  $$("[data-act]", d).forEach((b) => (b.onclick = () => act(b.dataset.act, item)));
}

function drawerJob(j) {
  const active = !TERMINAL.has(j.state);
  const k = j.spec.kind;
  return `<div class="drawer-head"><div class="grow"><h2>${esc(jobTitle(j))}</h2>${statePill(j.state)}</div><button class="icon-btn" data-act="close">${icon("x")}</button></div>
  <div class="drawer-body" style="flex:none">
    <div class="drawer-actions">
      ${j.state === "paused" ? `<button class="btn small" data-act="resume">${icon("play")}Resume</button>` : ""}
      ${["running", "assigned"].includes(j.state) ? `<button class="btn small" data-act="pause">${icon("pause")}Pause</button>` : ""}
      ${active ? `<button class="btn small danger" data-act="cancel">${icon("stop")}Cancel</button>` : `<button class="btn small" data-act="rerun">${icon("redo")}Run again</button>`}
    </div>
    <dl class="kv">
      <dt>Job ID</dt><dd class="mono">${j.id}</dd>
      <dt>Device</dt><dd>${esc(devName(j.device_id) || "–")}${j.attempt > 1 ? ` · attempt ${j.attempt}` : ""}</dd>
      <dt>Kind</dt><dd>${esc(jobKindLabel(j))}</dd>
      <dt>${k.type === "agent" ? "Prompt" : "Runs"}</dt><dd class="mono">${esc(jobWhat(j))}</dd>
      ${j.pending_reason ? `<dt>Waiting</dt><dd>${esc(j.pending_reason)}</dd>` : ""}
      ${j.error ? `<dt>Error</dt><dd style="color:var(--red)">${esc(j.error)}</dd>` : ""}
      <dt>Memory</dt><dd>${gb(j.spec.resources?.mem_mb || 0)} reserved${j.peak_mem_mb ? ` · peak ${gb(j.peak_mem_mb)}` : ""}</dd>
      <dt>Created</dt><dd>${time(j.created_ms)}</dd>
      <dt>Ran for</dt><dd>${j.started_ms ? dur((j.finished_ms || Date.now()) - j.started_ms) : "–"}</dd>
      ${j.exit_code != null ? `<dt>Exit code</dt><dd>${j.exit_code}</dd>` : ""}
    </dl>
  </div>`;
}

function drawerDevice(d) {
  const r = d.resources;
  const admin = S.app.is_admin;
  const jobs = S.jobs.filter((j) => j.device_id === d.info.device_id && !TERMINAL.has(j.state));
  return `<div class="drawer-head"><div class="grow"><h2>${esc(d.info.name)}</h2>${devicePill(d)}</div><button class="icon-btn" data-act="close">${icon("x")}</button></div>
  <div class="drawer-body">
    ${admin ? `<div class="drawer-actions">
      ${d.draining ? `<button class="btn small" data-act="undrain">${icon("play")}Accept work</button>` : `<button class="btn small" data-act="drain">${icon("pause")}Stop new work</button>`}
      ${!d.online ? `<button class="btn small danger" data-act="forget">${icon("trash")}Forget</button>` : ""}
    </div>` : ""}
    <dl class="kv">
      <dt>Hostname</dt><dd>${esc(d.info.hostname)}</dd>
      <dt>System</dt><dd>${esc(d.info.platform)} · ${esc(d.info.os_version)} · ${esc(d.info.arch)}</dd>
      <dt>CPU</dt><dd>${r.cpu_cores} cores · ${Math.round(r.cpu_usage)}% busy</dd>
      <dt>Memory</dt><dd>${gb(r.mem_available_mb)} free of ${gb(r.mem_total_mb)} · ${gb(d.schedulable_mb)} for jobs</dd>
      <dt>Disk</dt><dd>${gb(r.disk_available_mb)} free of ${gb(r.disk_total_mb)}</dd>
      ${r.battery ? `<dt>Battery</dt><dd>${Math.round(r.battery.percent)}%${r.battery.charging ? ", charging" : ""}</dd>` : ""}
      ${r.not_accepting_reason ? `<dt>Not sharing</dt><dd>${esc(r.not_accepting_reason)}</dd>` : ""}
      <dt>Agents</dt><dd>${d.info.agents.map((a) => `<span class="chip">${esc(a.kind)}</span>`).join("") || "–"}</dd>
      <dt>Last seen</dt><dd>${d.online ? "now" : ago(d.last_seen_ms)}</dd>
      <dt>Worker</dt><dd>${esc(d.info.worker_version)}</dd>
    </dl>
    <h2 style="font-size:16px">Running here</h2>
    ${jobs.length ? `<table class="table"><tbody>${jobs.map((j) => `<tr data-job="${j.id}"><td><span class="strong what" style="display:inline-block;max-width:260px;vertical-align:bottom">${esc(jobTitle(j))}</span></td><td style="text-align:right">${statePill(j.state)}</td></tr>`).join("")}</tbody></table>` : `<p class="dim">Nothing right now.</p>`}
  </div>`;
}

async function pullLogs() {
  const L = S.logs;
  if (!L) return;
  try {
    const q = L.after == null ? "" : `?after=${L.after}`;
    const chunks = await api("GET", `/api/jobs/${L.id}/logs${q}`);
    if (S.logs !== L || !chunks?.length) return;
    const el = $("#log");
    if (!el) return;
    const stick = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    for (const c of chunks) {
      const span = document.createElement("span");
      span.className = c.stream;
      span.textContent = c.data;
      el.append(span);
      L.after = c.seq;
    }
    if (stick) el.scrollTop = el.scrollHeight;
  } catch { /* the next tick retries */ }
}

async function act(what, item) {
  try {
    if (what === "close") { S.focus = null; renderDrawer(); renderContent(true); return; }
    if (what === "pause" || what === "resume" || what === "cancel") await api("POST", `/api/jobs/${item.id}/${what}`);
    if (what === "rerun") {
      const j = await api("POST", "/api/jobs", item.spec);
      S.focus = { type: "job", id: j.id };
      toast("Started again");
    }
    if (what === "drain" || what === "undrain") await api("POST", `/api/devices/${item.info.device_id}/drain`, { drain: what === "drain" });
    if (what === "forget") {
      return confirmModal(`Forget ${item.info.name}?`, "It disappears from the list. If it comes back online with its token it will reappear.", "Forget", async () => {
        await api("DELETE", `/api/devices/${item.info.device_id}`);
        S.focus = null;
        await tick(true);
      });
    }
    await tick(true);
  } catch (e) { fail(e); }
}

// ----- new job ----------------------------------------------------------------------

const KNOWN_AGENTS = ["claude", "codex", "opencode", "gemini", "aider"];

function newJob(mode = "command", preset = {}) {
  if (!S.app.can_control) return;
  const online = S.devices.filter((d) => d.online);
  const agents = [...new Set([...online.flatMap((d) => d.info.agents.map((a) => a.kind)), ...KNOWN_AGENTS])];
  const deviceOptions = (filter) => `<option value="">Best fit (most free memory)</option>` +
    online.filter(filter).map((d) => `<option value="${esc(d.info.device_id)}" ${preset.device === d.info.device_id ? "selected" : ""}>${esc(d.info.name)} · ${gb(d.schedulable_mb)} free</option>`).join("");
  openModal(`<h2>New job</h2><p class="lede">Weft runs it on the device with the most room, or the one you pick.</p>
    <div class="seg" style="margin-bottom:22px"><button class="${mode === "command" ? "on" : ""}" data-mode="command">${icon("terminal")}Command</button><button class="${mode === "agent" ? "on" : ""}" data-mode="agent">${icon("bot")}Agent</button></div>
    <form id="job-form">
      ${mode === "command" ? `
        <div class="field"><label>Command</label><textarea name="script" required placeholder="cargo test --release" spellcheck="false">${esc(preset.script || "")}</textarea></div>
        <div class="field"><label>Device</label><select name="device">${deviceOptions(() => true)}</select></div>
        <div class="row2"><div class="field"><label>Memory to reserve (MB)</label><input name="mem" type="number" min="16" value="256"></div>
        <div class="field"><label>Time limit (seconds)</label><input name="timeout" type="number" min="1" placeholder="none"></div></div>`
      : `
        <div class="row2"><div class="field"><label>Agent</label><select name="agent">${agents.map((a) => `<option>${esc(a)}</option>`).join("")}</select></div>
        <div class="field"><label>Device</label><select name="device">${deviceOptions(() => true)}</select></div></div>
        <div class="field"><label>Prompt</label><textarea name="prompt" required placeholder="Fix the failing tests and explain what was wrong" style="font-family:inherit"></textarea></div>
        <div class="row2"><div class="field"><label>Git repository (optional)</label><input name="repo" placeholder="https://github.com/you/app" spellcheck="false"></div>
        <div class="field"><label>Time limit (seconds)</label><input name="timeout" type="number" min="1" value="1800"></div></div>`}
      <div class="actions"><button type="button" class="btn big" data-x="cancel">Cancel</button><button class="btn grad big" type="submit">${icon("play")}Run</button></div>
    </form>`);
  $$("[data-mode]", $("#modal")).forEach((b) => (b.onclick = () => newJob(b.dataset.mode)));
  $('[data-x="cancel"]', $("#modal")).onclick = closeModal;
  $("#job-form").onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    try {
      let job;
      if (mode === "agent") {
        job = await api("POST", "/api/agents", {
          agent: f.agent, prompt: f.prompt, args: [],
          ...(f.device ? { device: f.device } : {}),
          ...(f.repo ? { repo: f.repo } : {}),
          ...(f.timeout ? { timeout_secs: Number(f.timeout) } : {}),
        });
      } else {
        job = await api("POST", "/api/jobs", {
          kind: { type: "shell", script: f.script },
          resources: { mem_mb: Number(f.mem) || 256, cpu: 1 },
          limits: f.timeout ? { timeout_secs: Number(f.timeout) } : {},
          placement: f.device ? { device: f.device } : {},
          workspace: { type: "isolated" },
        });
      }
      closeModal();
      S.view = "jobs";
      S.filter = "all";
      S.focus = { type: "job", id: job.id };
      await tick(true);
      toast("Job started");
    } catch (err) { fail(err); }
  };
}
$("#new-job").onclick = () => newJob();

// ----- binding --------------------------------------------------------------------

function bindContent() {
  const c = $("#content");
  $$("[data-filter]", c).forEach((b) => (b.onclick = () => { S.filter = b.dataset.filter; S.sel.clear(); renderContent(true); }));
  const q = $("#q", c);
  if (q) {
    q.oninput = () => {
      S.q = q.value;
      const pos = q.selectionStart;
      renderContent(true);
      const nq = $("#q");
      nq.focus();
      nq.setSelectionRange(pos, pos);
    };
  }
  $$("[data-x=new]", c).forEach((b) => (b.onclick = () => newJob()));
  $$("[data-add]", c).forEach((b) => (b.onclick = () => { S.addKind = b.dataset.add; renderContent(true); }));
  $$('[data-x="code"]', c).forEach((b) => (b.onclick = async () => {
    const body = ADD_KINDS.find((k) => k[0] === S.addKind)[3];
    try { S.code = { ...(await api("POST", "/api/pair/code", body)), kind: S.addKind }; renderContent(true); } catch (e) { fail(e); }
  }));
  const as = $('[data-x="autostart"]', c);
  if (as) as.onclick = async () => {
    try { S.autostart = await invoke("autostart_set", { enabled: !S.autostart }); as.classList.toggle("on", S.autostart); } catch (e) { fail(e); }
  };
  const lv = $('[data-x="leave"]', c);
  if (lv) lv.onclick = () => confirmModal("Leave this network?", S.app.mode === "host"
    ? "This computer stops hosting. Other devices lose their connection until you start it again; your job history is kept."
    : "This computer stops sharing and forgets the network. You can join again with a new code.", "Leave", async () => {
    S.app = await invoke("leave");
    S.focus = null;
    S.jobs = []; S.devices = [];
    await tick(true);
  });
  bindHero();
  bindSliders();
}

// Rows, checkboxes and bulk bars (delegated so re-renders keep working).
$("#content").addEventListener("click", async (e) => {
  const cb = e.target.closest("[data-sel]");
  if (cb) { const id = cb.dataset.sel; S.sel.has(id) ? S.sel.delete(id) : S.sel.add(id); return renderContent(true); }
  if (e.target.closest("[data-sel-all]")) {
    const ids = $$("[data-sel]").map((x) => x.dataset.sel);
    const all = ids.every((id) => S.sel.has(id));
    ids.forEach((id) => (all ? S.sel.delete(id) : S.sel.add(id)));
    return renderContent(true);
  }
  const dcb = e.target.closest("[data-dsel]");
  if (dcb) { const id = dcb.dataset.dsel; S.devSel.has(id) ? S.devSel.delete(id) : S.devSel.add(id); return renderContent(true); }
  if (e.target.closest("[data-dsel-all]")) {
    const ids = S.devices.map((d) => d.info.device_id);
    const all = ids.every((id) => S.devSel.has(id));
    ids.forEach((id) => (all ? S.devSel.delete(id) : S.devSel.add(id)));
    return renderContent(true);
  }
  const bulk = e.target.closest("[data-bulk]")?.dataset.bulk;
  if (bulk) {
    if (bulk === "clear") { S.sel.clear(); return renderContent(true); }
    const ids = [...S.sel];
    const results = await Promise.allSettled(ids.map((id) => api("POST", `/api/jobs/${id}/${bulk}`)));
    const bad = results.filter((r) => r.status === "rejected").length;
    toast(bad ? `${ids.length - bad} done, ${bad} could not ${bulk}` : `${ids.length} job${ids.length === 1 ? "" : "s"}: ${bulk}`, !!bad);
    S.sel.clear();
    return tick(true);
  }
  const dbulk = e.target.closest("[data-dbulk]")?.dataset.dbulk;
  if (dbulk) {
    if (dbulk === "clear") { S.devSel.clear(); return renderContent(true); }
    await Promise.allSettled([...S.devSel].map((id) => api("POST", `/api/devices/${id}/drain`, { drain: dbulk === "drain" })));
    S.devSel.clear();
    return tick(true);
  }
  const row = e.target.closest("[data-job], [data-device]");
  if (row && !e.target.closest("button")) {
    S.focus = row.dataset.job ? { type: "job", id: row.dataset.job } : { type: "device", id: row.dataset.device };
    renderContent(true);
    renderDrawer();
  }
});
$("#drawer").addEventListener("click", (e) => {
  const row = e.target.closest("[data-job]");
  if (row) { S.focus = { type: "job", id: row.dataset.job }; renderDrawer(); renderContent(true); }
});

document.addEventListener("keydown", (e) => {
  const typing = e.target.matches("input, textarea, select");
  if (e.key === "Escape") {
    if (!$("#modal").hidden) return closeModal();
    if (S.focus) { S.focus = null; renderDrawer(); return renderContent(true); }
  }
  if (!typing && $("#modal").hidden && S.app?.can_control && e.key.toLowerCase() === "n") { e.preventDefault(); newJob(); }
  if (!typing && e.key === "/" && S.view === "jobs") { e.preventDefault(); $("#q")?.focus(); }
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
      try { S.autostart = await invoke("autostart_get"); } catch { /* not supported */ }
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
    if (S.view === "add" && !S.app.is_admin) S.view = "overview";
    renderChrome();
    renderContent(force);
    if (S.focus && !force) renderDrawer();
    if (S.logs) pullLogs();
  } catch (e) {
    console.error(e);
  } finally {
    busy = false;
  }
}

paintIcons();
tick(true);
setInterval(tick, 1500);
