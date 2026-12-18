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
      lineHeight: 1.15,
      fontFamily: 'ui-monospace, "Cascadia Mono", Menlo, Consolas, monospace',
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
    if (term) term.dispose();
    term = null;
  };
}
