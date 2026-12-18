"use client";

import { useEffect, useState } from "react";
import { Desktop, Laptop, Phone } from "./icons";

/* A scripted, looping run: Claude Code on the laptop fans three README
   agents out to the desktop and the phone, then pulls their patches back. */

const LOOP = 44;
const TICK_MS = 420;

type State = "queued" | "running" | "done";

const DEVICES = [
  { id: "laptop", name: "laptop", Icon: Laptop, os: "windows", total: 15.7, base: 7.9 },
  { id: "desktop", name: "desktop", Icon: Desktop, os: "linux", total: 31.9, base: 9.6 },
  { id: "pixel", name: "pixel-8", Icon: Phone, os: "android · box", total: 7.6, base: 3.9 },
] as const;

const AGENTS = [
  {
    id: "a1",
    task: "README for weft-proto",
    device: "desktop",
    spawn: 3,
    start: 5,
    end: 24,
    diff: "+184 −0",
    steps: ["Read src/lib.rs", "Read src/agents.rs", "Grep \"pub enum\"", "Write README.md", "Edit README.md"],
  },
  {
    id: "a2",
    task: "README for weft-worker",
    device: "desktop",
    spawn: 4,
    start: 6,
    end: 28,
    diff: "+231 −0",
    steps: ["Read src/exec.rs", "Read src/platform.rs", "Bash cargo doc --no-deps", "Write README.md", "Edit README.md"],
  },
  {
    id: "a3",
    task: "README for weft-cli",
    device: "pixel",
    spawn: 5,
    start: 8,
    end: 32,
    diff: "+142 −0",
    steps: ["Read src/main.rs", "Bash weft --help", "Read src/mcp.rs", "Write README.md", "Edit README.md"],
  },
] as const;

const LOG: { at: number; kind: "user" | "tool" | "out" | "ok" | "text"; text: string }[] = [
  { at: 1, kind: "user", text: "Write a README for each crate. Use the other machines." },
  { at: 2, kind: "tool", text: "weft_devices" },
  { at: 2, kind: "out", text: "3 online · 33.3G free · all three have claude" },
  { at: 3, kind: "tool", text: 'weft_spawn_agent claude "README for weft-proto"' },
  { at: 3, kind: "out", text: "placed on desktop · most room after placing" },
  { at: 4, kind: "tool", text: 'weft_spawn_agent claude "README for weft-worker"' },
  { at: 4, kind: "out", text: "placed on desktop" },
  { at: 5, kind: "tool", text: 'weft_spawn_agent claude "README for weft-cli"' },
  { at: 5, kind: "out", text: "placed on pixel-8 · linux box" },
  { at: 9, kind: "text", text: "Three agents are running. I'll wait for them." },
  { at: 24, kind: "ok", text: "weft-proto finished · 1 file +184" },
  { at: 28, kind: "ok", text: "weft-worker finished · 1 file +231" },
  { at: 32, kind: "ok", text: "weft-cli finished · 1 file +142" },
  { at: 34, kind: "tool", text: "weft_diff × 3  →  git apply" },
  { at: 36, kind: "text", text: "Done. Three READMEs, written on two other machines. Nothing ran here but me." },
];

function stateOf(a: (typeof AGENTS)[number], t: number): State | null {
  if (t < a.spawn) return null;
  if (t < a.start) return "queued";
  if (t < a.end) return "running";
  return "done";
}

function Dot({ state }: { state: State }) {
  if (state === "running") return <span className="pulse inline-block size-2 rounded-full bg-hi" />;
  if (state === "done") return <span className="inline-block size-2 rounded-full border border-mut bg-mut" />;
  return <span className="inline-block size-2 rounded-full border border-faint" />;
}

export function LoomDemo() {
  const [t, setT] = useState(0);

  useEffect(() => {
    const id = setInterval(() => setT((x) => (x + 1) % LOOP), TICK_MS);
    return () => clearInterval(id);
  }, []);

  const orchestratorDone = t >= 37;
  const running = AGENTS.map((a) => ({ a, s: stateOf(a, t) }));

  const used = (dev: string, base: number) =>
    base + running.filter(({ a, s }) => a.device === dev && s === "running").length * 0.8 + (dev === "laptop" && !orchestratorDone ? 0.5 : 0);

  return (
    <div
      className="win mx-auto max-w-[1100px] text-left"
      role="img"
      aria-label="Mitochondria's Loom view: Claude Code on the laptop sends three README agents to the desktop and the phone, watches them work, and applies their changes."
    >
      {/* title bar */}
      <div className="flex h-10 items-center gap-2 border-b border-line bg-panel-2 px-4">
        <span className="size-2.5 rounded-full bg-line-2" />
        <span className="size-2.5 rounded-full bg-line-2" />
        <span className="size-2.5 rounded-full bg-line-2" />
        <span className="ml-3 font-mono text-[12px] text-mut">mitochondria · loom</span>
        <span className="ml-auto font-mono text-[11px] text-faint">
          {orchestratorDone ? "4 done" : `${running.filter((r) => r.s === "running").length + 1} running`}
        </span>
      </div>

      <div className="grid min-h-[430px] grid-cols-1 md:grid-cols-[230px_1fr] lg:grid-cols-[230px_1fr_1.05fr]">
        {/* devices */}
        <aside className="hidden border-r border-line p-4 md:block">
          <p className="mb-3 font-mono text-[10px] uppercase tracking-[0.16em] text-faint">Devices</p>
          <ul className="space-y-4">
            {DEVICES.map((d) => {
              const u = used(d.id, d.base);
              const pct = Math.min(100, (u / d.total) * 100);
              return (
                <li key={d.id}>
                  <div className="flex items-center gap-2 text-[13px] text-hi">
                    <d.Icon className="size-4 text-mut" />
                    {d.name}
                    <span className="ml-auto font-mono text-[10px] text-faint">{d.os}</span>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-chip">
                    <div className="h-full rounded-full bg-hi transition-[width] duration-700" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="mt-1.5 flex justify-between font-mono text-[10px] text-faint">
                    <span>{u.toFixed(1)}G used</span>
                    <span>{(d.total - u).toFixed(1)}G free</span>
                  </div>
                </li>
              );
            })}
          </ul>
        </aside>

        {/* threads */}
        <section className="border-line p-4 lg:border-r">
          <p className="mb-3 font-mono text-[10px] uppercase tracking-[0.16em] text-faint">Threads</p>
          <div className="rounded-xl border border-line bg-chip p-3">
            <div className="flex items-center gap-2.5 text-[13px]">
              <Dot state={orchestratorDone ? "done" : "running"} />
              <span className="text-hi">claude</span>
              <span className="truncate text-mut">orchestrator</span>
              <span className="chip ml-auto">laptop</span>
            </div>
            <ul className="mt-2 space-y-1.5 border-l border-line-2 pl-4">
              {running.map(({ a, s }) =>
                s ? (
                  <li key={a.id} className="rise rounded-lg px-2 py-1.5 hover:bg-chip">
                    <div className="flex items-center gap-2.5 text-[13px]">
                      <Dot state={s} />
                      <span className="truncate text-fg">{a.task}</span>
                      <span className="chip ml-auto shrink-0">{a.device === "pixel" ? "pixel-8" : a.device}</span>
                    </div>
                    <p className="mt-1 truncate pl-[18px] font-mono text-[11px] text-faint">
                      {s === "queued" && "starting…"}
                      {s === "running" && `● ${a.steps[Math.min(a.steps.length - 1, Math.floor(((t - a.start) / (a.end - a.start)) * a.steps.length))]}`}
                      {s === "done" && `✓ ${a.diff}`}
                    </p>
                  </li>
                ) : null,
              )}
            </ul>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2 font-mono text-[10px] text-faint">
            {["queued", "running", "done"].map((k) => (
              <div key={k} className="rounded-lg border border-line px-2 py-1.5">
                <div className="text-[15px] text-hi">
                  {running.filter((r) => r.s === k).length + (k === "running" && !orchestratorDone ? 1 : 0) + (k === "done" && orchestratorDone ? 1 : 0)}
                </div>
                {k}
              </div>
            ))}
          </div>
        </section>

        {/* transcript */}
        <section className="hidden bg-bg-2 p-4 font-mono text-[12px] leading-relaxed lg:block">
          <p className="mb-3 text-[10px] uppercase tracking-[0.16em] text-faint">claude · laptop</p>
          <div className="space-y-1.5">
            {LOG.filter((l) => l.at <= t).map((l, i) => (
              <div key={i} className="rise">
                {l.kind === "user" && <p className="text-hi">&gt; {l.text}</p>}
                {l.kind === "tool" && (
                  <p className="text-fg">
                    <span className="text-hi">●</span> {l.text}
                  </p>
                )}
                {l.kind === "out" && <p className="pl-4 text-faint">└ {l.text}</p>}
                {l.kind === "ok" && <p className="text-mut">✓ {l.text}</p>}
                {l.kind === "text" && <p className="font-sans text-[13px] text-fg">{l.text}</p>}
              </div>
            ))}
            {!orchestratorDone && <span className="caret inline-block h-3.5 w-1.5 translate-y-0.5 bg-hi" />}
          </div>
        </section>
      </div>
    </div>
  );
}
