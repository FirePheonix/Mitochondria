"use client";

import { useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { Desktop, Laptop, Phone } from "./icons";

/* Live clips for the feature cells. Each is a pure function of a tick that
   only advances while the clip is on screen, like a muted looping video. */

function useClip(loop: number, ms = 450) {
  const ref = useRef<HTMLDivElement>(null);
  const [t, setT] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let id: ReturnType<typeof setInterval> | undefined;
    const io = new IntersectionObserver(([e]) => {
      clearInterval(id);
      if (e.isIntersecting) id = setInterval(() => setT((x) => (x + 1) % loop), ms);
    });
    io.observe(el);
    return () => {
      io.disconnect();
      clearInterval(id);
    };
  }, [loop, ms]);
  return [ref, t] as const;
}

function Clip({ r, label, children, pad = true }: { r: Ref<HTMLDivElement>; label: string; children: ReactNode; pad?: boolean }) {
  return (
    <div ref={r} className="demo" role="img" aria-label={label}>
      <div className={`absolute inset-0 flex flex-col justify-center ${pad ? "p-6 sm:p-8" : ""}`}>{children}</div>
    </div>
  );
}

function Mini({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  return (
    <div className="win w-full">
      <div className="win-bar h-8! text-[11px]">
        <span className="size-2 rounded-full bg-chip-2" />
        {title}
        <span className="ml-auto">{right}</span>
      </div>
      <div className="p-3.5">{children}</div>
    </div>
  );
}

const DEV = { laptop: Laptop, desktop: Desktop, "pixel-8": Phone } as const;
type DevName = keyof typeof DEV;

function DevRow({ n, pct, on = true, hl = false, note }: { n: DevName; pct: number; on?: boolean; hl?: boolean; note?: string }) {
  const Icon = DEV[n];
  return (
    <div className={`transition-opacity duration-500 ${on ? "" : "opacity-35"}`}>
      <div className="flex items-center gap-2 text-[11.5px]">
        <Icon className="size-3.5 text-mut" />
        <span className="text-hi">{n}</span>
        {hl && <span className="tag h-4! text-[10px]!">+ job</span>}
        <span className="ml-auto font-mono text-[10px] text-faint">{note ?? (on ? `${Math.round(100 - pct)}% free` : "offline")}</span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-chip">
        <div className="h-full rounded-full bg-hi transition-[width] duration-700" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/* ---------- how it works ---------- */

export function PlaceClip() {
  const [r, t] = useClip(12, 600);
  const placed = t >= 3;
  return (
    <Clip r={r} label="A new job lands on the desktop, the device with the most room left.">
      <Mini title="new job · 768 MB" right={<span className="font-mono">{placed ? "placed" : "placing…"}</span>}>
        <div className="space-y-3">
          <DevRow n="laptop" pct={78} />
          <DevRow n="desktop" pct={placed ? 38 : 30} hl={placed} />
          <DevRow n="pixel-8" pct={66} />
        </div>
      </Mini>
    </Clip>
  );
}

const STREAM = [
  "running 14 tests",
  "test net::retry ... ok",
  "test net::backoff ... ok",
  "test proto::roundtrip ... ok",
  "test exec::kill_tree ... ok",
  "test result: ok. 14 passed",
];
export function StreamClip() {
  const [r, t] = useClip(10, 500);
  return (
    <Clip r={r} label="Output from a job on the desktop streams back live.">
      <Mini title="cargo test · desktop" right={<span className="font-mono">{t >= STREAM.length ? "exit 0" : "live"}</span>}>
        <div className="h-[118px] space-y-1 overflow-hidden font-mono text-[11px]">
          {STREAM.slice(0, Math.min(t + 1, STREAM.length)).map((l, i) => (
            <p key={i} className={`rise ${i === STREAM.length - 1 ? "text-hi" : "text-mut"}`}>
              {l}
            </p>
          ))}
        </div>
      </Mini>
    </Clip>
  );
}

export function MoveClip() {
  const [r, t] = useClip(14, 600);
  const gone = t >= 3 && t < 12;
  const moved = t >= 6;
  return (
    <Clip r={r} label="The laptop goes offline; after the grace period its job restarts on the desktop.">
      <Mini title="WFT-211 · attempt" right={<span className="font-mono">{moved ? "2" : "1"}</span>}>
        <div className="space-y-3">
          <DevRow n="laptop" pct={gone ? 0 : moved ? 40 : 64} on={!gone} note={gone ? (moved ? "offline" : `grace ${6 - t}s`) : undefined} />
          <DevRow n="desktop" pct={moved ? 44 : 32} hl={moved} />
        </div>
        <p className="mt-3 font-mono text-[10.5px] text-faint">{moved ? "re-queued · running on desktop" : gone ? "laptop went quiet…" : "running on laptop"}</p>
      </Mini>
    </Clip>
  );
}

/* ---------- loom ---------- */

export function JobsClip() {
  const [r, t] = useClip(12, 700);
  const rows = [
    { id: "212", s: t >= 8 ? "done" : "run", txt: "fix the flaky test", d: "desktop" },
    { id: "211", s: "run", txt: "cargo test --release", d: "desktop" },
    { id: "213", s: t >= 4 ? "run" : "queue", txt: "make -j8", d: t >= 4 ? "laptop" : "—" },
    { id: "210", s: "run", txt: "npm test", d: "pixel-8" },
  ];
  return (
    <Clip r={r} label="A list of jobs: running, queued until memory frees up, then finished.">
      <Mini title="Jobs" right={<span className="font-mono">all devices</span>}>
        <div className="divide-y divide-line">
          {rows.map((j) => (
            <div key={j.id} className="flex items-center gap-2 py-2 text-[11.5px]">
              <span className="w-8 font-mono text-[10px] text-faint">{j.id}</span>
              {j.s === "run" && <span className="pulse size-2 rounded-full bg-hi" />}
              {j.s === "done" && <span className="grid size-2.5 place-items-center rounded-full bg-hi" />}
              {j.s === "queue" && <span className="size-2 rounded-full border border-dashed border-faint" />}
              <span className="truncate text-hi">{j.txt}</span>
              <span className="chip ml-auto h-5! text-[10px]!">{j.d}</span>
            </div>
          ))}
        </div>
      </Mini>
    </Clip>
  );
}

const TYPED = "also print a trailing newline";
export function TermClip() {
  const [r, t] = useClip(40, 140);
  const n = Math.min(TYPED.length, Math.max(0, t - 4));
  return (
    <Clip r={r} label="Typing into Codex's terminal on the laptop from the phone.">
      <div className="win w-full bg-[#0b0b0c]! text-[#e6e6e8]">
        <div className="win-bar h-8! border-white/10! text-[11px] text-white/50!">
          codex · laptop · pty
          <span className="ml-auto rounded border border-white/15 px-1.5 text-[10px]">from pixel-8</span>
        </div>
        <pre className="p-3.5 font-mono text-[11px] leading-[1.7] whitespace-pre-wrap">
          <span className="text-white/45">codex </span>edited src/main.rs (+24 −3){"\n"}
          <span className="text-white/45">codex </span>ran cargo test · 18 passed{"\n\n"}
          <span className="text-white/45">you   </span>
          {TYPED.slice(0, n)}
          <span className="caret ml-px inline-block h-3 w-1.5 translate-y-0.5 bg-white" />
        </pre>
      </div>
    </Clip>
  );
}

export function PatchClip() {
  const [r, t] = useClip(12, 650);
  return (
    <Clip r={r} label="weft diff shows what an agent changed, weft apply brings it into your repo.">
      <Mini title="~/app">
        <div className="space-y-1 font-mono text-[11px]">
          <p className="text-hi">
            <span className="text-faint">$ </span>weft diff 7f3a --stat
          </p>
          {t >= 1 && <p className="rise text-mut"> src/net.rs     | 31 +++++++---</p>}
          {t >= 2 && <p className="rise text-mut"> tests/retry.rs | 16 ++++++++</p>}
          {t >= 3 && <p className="rise text-mut"> 2 files changed, +40 −7</p>}
          {t >= 5 && (
            <p className="rise pt-1 text-hi">
              <span className="text-faint">$ </span>weft apply 7f3a
            </p>
          )}
          {t >= 6 && <p className="rise text-hi">✓ applied cleanly</p>}
        </div>
      </Mini>
    </Clip>
  );
}

/* ---------- phone ---------- */

export function BatteryClip() {
  const [r, t] = useClip(16, 500);
  const level = t < 10 ? 41 - t * 1.4 : 27 + (t - 10) * 2.5;
  const charging = t >= 10;
  const paused = level < 30 && !charging;
  return (
    <Clip r={r} label="The phone stops taking work below 30% battery, and starts again when charging.">
      <Mini title="pixel-8" right={<span className="font-mono">{paused ? "paused" : "accepting work"}</span>}>
        <div className="flex items-center gap-3">
          <div className="relative h-7 w-14 rounded-md p-0.5 shadow-[inset_0_0_0_1.5px_var(--mut)]">
            <div className="h-full rounded-sm bg-hi transition-[width] duration-500" style={{ width: `${level}%` }} />
          </div>
          <span className="font-mono text-[18px] text-hi">{Math.round(level)}%</span>
          {charging && <span className="tag">charging</span>}
        </div>
        <div className="mt-3 h-1 rounded-full bg-chip">
          <div className="relative h-full" style={{ width: "30%" }}>
            <span className="absolute top-1/2 right-0 h-3 w-px -translate-y-1/2 bg-mut" />
          </div>
        </div>
        <p className="mt-2 font-mono text-[10.5px] text-faint">{paused ? "battery 28% below 30%" : "stops below 30% unless charging"}</p>
      </Mini>
    </Clip>
  );
}

export function ShareClip() {
  const [r, t] = useClip(16, 450);
  const steps = [1, 1, 1.5, 2, 2.5, 3, 3, 3, 3, 2.5, 2, 2, 2, 2, 1.5, 1];
  const gb = steps[t];
  return (
    <Clip r={r} label="Dragging the slider that sets how much of the phone's memory Mitochondria may use.">
      <Mini title="This phone · memory">
        <div className="flex justify-between text-[12px]">
          <span className="text-hi">Mitochondria may use</span>
          <span className="font-mono text-hi">{gb.toFixed(1)} GB</span>
        </div>
        <div className="relative mt-4 h-1.5 rounded-full bg-chip">
          <span className="absolute inset-y-0 left-0 rounded-full bg-hi transition-[width] duration-300" style={{ width: `${(gb / 7.6) * 100}%` }} />
          <span
            className="absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full bg-panel shadow-[0_0_0_1px_var(--line-2),0_2px_6px_rgb(0_0_0/.3)] transition-[left] duration-300"
            style={{ left: `${(gb / 7.6) * 100}%` }}
          />
          <span className="absolute top-1/2 h-3 w-px -translate-y-1/2 bg-mut" style={{ left: `${(0.6 / 7.6) * 100}%` }} />
        </div>
        <p className="mt-3 font-mono text-[10.5px] text-faint">0.6 GB in use now · 7.6 GB total</p>
        <p className="font-mono text-[10.5px] text-faint">lowering it never stops a running job</p>
      </Mini>
    </Clip>
  );
}

export function CleanClip() {
  const [r, t] = useClip(12, 550);
  const cleaning = t >= 3 && t < 6;
  const done = t >= 6;
  const parts = [
    { k: "workspaces", mb: 268 },
    { k: "box packages", mb: 121 },
    { k: "box /tmp", mb: 23 },
  ];
  return (
    <Clip r={r} label="Clearing 412 MB of Mitochondria's cache on the phone.">
      <Mini title="Storage · pixel-8" right={<span className="font-mono">{done ? "0 MB" : "412 MB"}</span>}>
        <div className="space-y-2">
          {parts.map((p) => (
            <div key={p.k} className="flex items-center gap-2 text-[11.5px]">
              <span className="w-24 text-mut">{p.k}</span>
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-chip">
                <div className="h-full rounded-full bg-hi transition-[width] duration-700" style={{ width: done || cleaning ? "0%" : `${(p.mb / 268) * 100}%` }} />
              </div>
              <span className="w-12 text-right font-mono text-[10px] text-faint">{done ? "0" : p.mb} MB</span>
            </div>
          ))}
        </div>
        <div className="mt-3 flex justify-end">
          <span className={`rounded-full px-3 py-1 text-[11px] font-medium transition ${done ? "bg-chip text-mut" : "bg-hi text-bg"}`}>
            {done ? "✓ Cleared 412 MB" : cleaning ? "Clearing…" : "Clear 412 MB"}
          </span>
        </div>
      </Mini>
    </Clip>
  );
}

/* ---------- get started ---------- */

export function HostClip() {
  const [r, t] = useClip(10, 600);
  return (
    <Clip r={r} label="The desktop app starts a network here and shows a pairing code.">
      <Mini title="Mitochondria · desktop">
        <p className="text-[12px] text-mut">{t >= 2 ? "Network running on this computer" : "Start a network here"}</p>
        <p className="mt-3 text-center font-mono text-[30px] tracking-[0.25em] text-hi">{t >= 2 ? "482 913" : "··· ···"}</p>
        <p className="mt-2 text-center font-mono text-[10.5px] text-faint">{t >= 2 ? "Add a device · code valid 10 min" : "starting…"}</p>
      </Mini>
    </Clip>
  );
}

export function JoinClip() {
  const [r, t] = useClip(14, 380);
  const code = "482913".slice(0, Math.max(0, t - 2));
  const joined = t >= 10;
  return (
    <Clip r={r} label="A phone joins the network by typing the 6-digit code.">
      <Mini title="Mitochondria · pixel-8" right={<span className="font-mono">{joined ? "joined" : "join"}</span>}>
        <div className="flex justify-center gap-1.5">
          {Array.from({ length: 6 }).map((_, i) => (
            <span key={i} className="grid h-9 w-7 place-items-center rounded-md bg-chip font-mono text-[15px] text-hi shadow-[inset_0_0_0_1px_var(--line)]">
              {code[i] ?? ""}
            </span>
          ))}
        </div>
        <p className="mt-3 text-center text-[11.5px] text-mut">{joined ? "✓ Found the network on Wi-Fi · sharing this phone" : "Enter the code from Add a device"}</p>
      </Mini>
    </Clip>
  );
}

const TOOLS = ["weft_devices", "weft_spawn_agent", "weft_run", "weft_jobs", "weft_diff", "weft_cancel"];
export function McpClip() {
  const [r, t] = useClip(14, 450);
  return (
    <Clip r={r} label="Adding Mitochondria to Claude Code as an MCP server; its tools appear.">
      <Mini title="terminal · laptop">
        <p className="font-mono text-[11px] text-hi">
          <span className="text-faint">$ </span>claude mcp add weft -- weft mcp
        </p>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {TOOLS.slice(0, Math.max(0, t - 1)).map((n) => (
            <span key={n} className="chip rise h-5! text-[10px]!">
              {n}
            </span>
          ))}
        </div>
      </Mini>
    </Clip>
  );
}
