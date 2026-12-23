// An interactive terminal for a job that runs in a pseudo-terminal.
//
//   const unmount = mountTerminal(el, { jobId, io: { getJson, postJson, onEvent } });
//
// io.getJson(path) -> Promise<json>        GET an API path (e.g. "/api/jobs/ID/logs")
// io.postJson(path, body) -> Promise<json>  POST JSON to an API path
// io.onEvent(handler) -> unsubscribe        live events ({type:"log", job_id, chunk}, ...);
//                                           the return value may be omitted. Without
//                                           onEvent (the desktop app has no WebSocket)
//                                           the output is polled instead.
// io.copy(text) / io.paste() -> Promise      optional: the clipboard, where the page's own
//                                           (navigator.clipboard) isn't allowed.
//
// Copy and paste work as in Windows Terminal: Ctrl+C copies a selection (and
// interrupts when nothing is selected), Ctrl+Shift+C always copies, Ctrl+V,
// Ctrl+Shift+V and Shift+Insert paste, right-click copies a selection or pastes.
// What the program puts on the clipboard itself (OSC 52, as Claude Code does with
// its sign-in link) is copied too.
//
// It replays the job's stored output from the start, then follows it live,
// sends what you type to /input (batched) and the window size to /resize.
// No CDN: xterm.js is loaded from ./vendor/xterm next to this file, as plain
// <script src> and <link>, so a strict CSP (script-src 'self') holds.

const base = typeof import.meta !== "undefined" && import.meta.url ? import.meta.url : "http://localhost/shared/terminal.js";
const asset = (name) => new URL(`./vendor/xterm/${name}`, base).href;

let assets = null;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error(`could not load ${src}`));
    document.head.appendChild(s);
  });
}

function loadCss(href) {
  if ([...document.querySelectorAll("link[rel=stylesheet]")].some((l) => l.href === href)) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const l = document.createElement("link");
    l.rel = "stylesheet";
    l.href = href;
    l.onload = resolve;
    l.onerror = () => reject(new Error(`could not load ${href}`));
    document.head.appendChild(l);
  });
}

function ensureXterm() {
  if (!assets) {
    assets = Promise.all([loadCss(asset("xterm.css")), loadScript(asset("xterm.js")).then(() => loadScript(asset("addon-fit.js")))]).catch((e) => {
      assets = null;
      throw e;
    });
  }
  return assets;
}

/// Keeps a job's output in order and exactly once: the stored log from seq 0,
/// then live chunks, filling any gap from the stored log.
export function createFeed({ jobId, getJson, write }) {
  let last = -1;
  let replaying = true;
  let queue = [];
  let chain = Promise.resolve();
  const path = (after) => `/api/jobs/${encodeURIComponent(jobId)}/logs${after >= 0 ? `?after=${after}` : ""}`;

  function emit(chunk) {
    if (chunk.seq <= last) return;
    last = chunk.seq;
    write(chunk);
  }

  async function catchUp() {
    for (;;) {
      const page = await getJson(path(last));
      if (!Array.isArray(page) || page.length === 0) return;
      const before = last;
      for (const c of page) emit(c);
      if (last === before) return;
    }
  }

  async function handle(chunk) {
    if (chunk.seq <= last) return;
    if (chunk.seq > last + 1) await catchUp();
    emit(chunk);
  }

  return {
    get replaying() {
      return replaying;
    },
    async replay() {
      await catchUp();
      replaying = false;
      const held = queue;
      queue = [];
      for (const c of held) chain = chain.then(() => handle(c));
      await chain;
    },
    live(chunk) {
      if (replaying) queue.push(chunk);
      else chain = chain.then(() => handle(chunk)).catch(() => {});
    },
    /** Fetch whatever arrived since the last chunk (for hosts without live events). */
    poll() {
      if (!replaying) chain = chain.then(catchUp).catch(() => {});
      return chain;
    },
  };
}

/// The text an OSC 52 sequence puts on the clipboard ("c;BASE64"), or null for a
/// request to read the clipboard (never answered) or anything that isn't base64.
export function clipboardText(data) {
  const payload = String(data).slice(String(data).indexOf(";") + 1);
  if (!payload || payload === "?" || !/^[A-Za-z0-9+/]+={0,2}$/.test(payload)) return null;
  try {
    const bytes = Uint8Array.from(atob(payload), (c) => c.charCodeAt(0));
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

/// What a key press does to the clipboard: "copy", "paste", or null (it goes to the program).
export function clipboardKey(ev, hasSelection) {
  if (ev.type !== "keydown" || ev.altKey) return null;
  const key = String(ev.key).toLowerCase();
  const mod = ev.ctrlKey || ev.metaKey;
  if (key === "insert") return ev.shiftKey && !mod ? "paste" : mod && hasSelection ? "copy" : null;
  if (!mod) return null;
  if (key === "c") return ev.shiftKey || hasSelection ? "copy" : null;
  if (key === "v") return "paste";
  return null;
}

export function mountTerminal(el, { jobId, io, theme, fontSize, autoFocus = true }) {
  let disposed = false;
  let term = null;
  let ro = null;
  let off = null;
  let flushTimer = null;
  let resizeTimer = null;
  let typed = "";
  let sending = false;
  const idPath = encodeURIComponent(jobId);

  async function flushInput() {
    if (sending || !typed) return;
    sending = true;
    while (typed && !disposed) {
      const data = typed;
      typed = "";
      try {
        await io.postJson(`/api/jobs/${idPath}/input`, { data });
      } catch {
        // The job ended or its device is away: nothing to type into.
      }
    }
    sending = false;
  }

  const copy = (text) => {
    if (!text) return;
    const done = typeof io.copy === "function" ? io.copy(text) : navigator.clipboard?.writeText(text);
    Promise.resolve(done).catch(() => {});
  };
  const paste = () => {
    const got = typeof io.paste === "function" ? io.paste() : navigator.clipboard?.readText();
    Promise.resolve(got)
      .then((text) => {
        if (text && term && !disposed) term.paste(text);
      })
      .catch(() => {});
  };
  const onContextMenu = (e) => {
    if (!term) return;
    e.preventDefault();
    if (term.hasSelection()) {
      copy(term.getSelection());
      term.clearSelection();
    } else paste();
  };

  function sendSize() {
    if (!term) return;
    io.postJson(`/api/jobs/${idPath}/resize`, { cols: term.cols, rows: term.rows }).catch(() => {});
  }

  (async () => {
    try {
      await ensureXterm();
    } catch (e) {
      if (!disposed) el.textContent = String(e.message || e);
      return;
    }
    if (disposed) return;
    term = new globalThis.Terminal({
      cursorBlink: true,
      scrollback: 5000,
      fontSize: fontSize || 13,
      // Rows touch, so block characters (agents' logos and art) join up instead of striping.
      lineHeight: 1,
      fontFamily: '"Cascadia Mono", "Cascadia Code", "SF Mono", Menlo, "DejaVu Sans Mono", Consolas, monospace',
      theme: theme || { background: "#0d0f12", foreground: "#d8dde4" },
    });
    const fit = new globalThis.FitAddon.FitAddon();
    term.loadAddon(fit);
    term.open(el);
    const refit = () => {
      try {
        fit.fit();
      } catch {
        // The element is not laid out yet.
      }
    };
    refit();

    term.attachCustomKeyEventHandler((ev) => {
      const act = clipboardKey(ev, term.hasSelection());
      if (!act) return true;
      ev.preventDefault();
      if (act === "copy") {
        copy(term.getSelection());
        term.clearSelection();
      } else paste();
      return false;
    });
    el.addEventListener("contextmenu", onContextMenu);

    const feed = createFeed({
      jobId,
      getJson: io.getJson,
      write: (c) => term.write(c.stream === "system" ? `\x1b[2m[mito] ${c.data.replace(/\r?\n/g, "\r\n")}\x1b[0m` : c.data),
    });
    // Answers the terminal makes to old output (cursor position and the like)
    // must not reach the job: nothing is sent until the replay has been drawn.
    term.onData((d) => {
      if (feed.replaying) return;
      typed += d;
      clearTimeout(flushTimer);
      flushTimer = setTimeout(flushInput, 15);
    });
    // The program copying something (Claude Code's sign-in link): onto the clipboard,
    // but only as it happens, not when old output is replayed.
    term.parser.registerOscHandler(52, (data) => {
      const text = clipboardText(data);
      if (text && !feed.replaying) copy(text);
      return true;
    });
    term.onResize(() => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(sendSize, 150);
    });
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => requestAnimationFrame(refit));
      ro.observe(el);
    }
    if (typeof io.onEvent === "function") {
      const unsub = io.onEvent((ev) => {
        if (ev && ev.type === "log" && ev.job_id === jobId && ev.chunk) feed.live(ev.chunk);
      });
      off = typeof unsub === "function" ? unsub : null;
    } else {
      const timer = setInterval(() => feed.poll(), 400);
      off = () => clearInterval(timer);
    }

    try {
      await feed.replay();
      await new Promise((resolve) => term.write("", resolve));
    } catch (e) {
      term.write(`\r\n\x1b[2m[mito] could not load the output: ${String(e.message || e)}\x1b[0m\r\n`);
    }
    if (disposed) return;
    sendSize();
    if (autoFocus) term.focus();
  })();

  return function unmount() {
    disposed = true;
    clearTimeout(flushTimer);
    clearTimeout(resizeTimer);
    if (off) off();
    if (ro) ro.disconnect();
    el.removeEventListener("contextmenu", onContextMenu);
    if (term) term.dispose();
    term = null;
  };
}
