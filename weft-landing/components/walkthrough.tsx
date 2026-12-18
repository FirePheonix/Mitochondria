"use client";

import { useState, type ReactNode } from "react";
import { Desktop, Gauge, Laptop, Layers, Phone, Terminal } from "./icons";

const TABS = [
  {
    key: "jobs",
    label: "Jobs",
    Icon: Layers,
    title: "Every job, on the right machine.",
    body: "Commands and agents queue in one place. Each one lands on the device with the most room after placing it, and anything that can't run yet tells you why in plain words.",
  },
  {
    key: "loom",
    label: "Loom",
    Icon: Desktop,
    title: "See every agent, wherever it runs.",
    body: "A live tree of agents and the sub-agents they spawn, on every device, with each one's transcript as it works. On the desktop app, the web dashboard and your phone.",
  },
  {
    key: "term",
    label: "Terminals",
    Icon: Terminal,
    title: "A real terminal for any agent.",
    body: "Run Codex, Claude or any interactive tool in a real PTY. Watch it, type into it and resize it from any device, or attach from your shell with mito attach.",
  },
  {
    key: "mem",
    label: "Memory",
    Icon: Gauge,
    title: "You decide what each machine gives.",
    body: "Set how much RAM Mitochondria may use on each device, from any device. Watch per-job memory live. Lowering a limit never kills a job that's already running.",
  },
] as const;

type Key = (typeof TABS)[number]["key"];

export function ProductTour() {
  const [tab, setTab] = useState<Key>("jobs");
  const i = TABS.findIndex((t) => t.key === tab);
  const next = () => setTab(TABS[(i + 1) % TABS.length].key);

  return (
    <div className="mx-auto max-w-[900px]">
      <div className="win grid grid-cols-2 gap-1 p-1 sm:grid-cols-4" role="tablist">
        {TABS.map((t) => {
          const on = t.key === tab;
          return (
            <button
              key={t.key}
              role="tab"
              aria-selected={on}
              onClick={() => setTab(t.key)}
              className={`relative overflow-hidden rounded-lg px-3 py-2.5 text-left transition-colors ${on ? "bg-chip-2" : "hover:bg-chip"}`}
            >
              <div className={`flex items-center gap-2 text-[13px] font-medium ${on ? "text-hi" : "text-mut"}`}>
                <t.Icon className="size-4" />
                {t.label}
              </div>
              {on && (
                <span
                  key={t.key}
                  onAnimationEnd={next}
                  className="absolute inset-x-3 bottom-0 h-px origin-left bg-hi"
                  style={{ animation: "fill 7s linear forwards" }}
                />
              )}
            </button>
          );
        })}
      </div>
      <div key={`p-${tab}`} className="rise win mt-3">
        {tab === "jobs" && <JobsPanel />}
        {tab === "loom" && <LoomPanel />}
        {tab === "term" && <TermPanel />}
        {tab === "mem" && <MemPanel />}
      </div>
      <p key={tab} className="rise mx-auto mt-5 max-w-xl text-center text-[13.5px] text-white/70 [[data-theme=light]_&]:text-black/60">
        <span className="text-white [[data-theme=light]_&]:text-black">{TABS[i].title}</span> {TABS[i].body}
      </p>
    </div>
  );
}

/* ---------- panels: a light, list-first app UI ---------- */

function Bar({ children }: { children: ReactNode }) {
  return <div className="flex h-11 items-center gap-2 border-b border-line bg-panel-2 px-4 text-[13px] text-mut">{children}</div>;
}

function StateIcon({ s }: { s: "run" | "queue" | "done" | "fail" }) {
  if (s === "run")
    return (
      <span className="relative inline-flex size-3.5 items-center justify-center rounded-full border-[1.5px] border-hi">
        <span className="pulse size-1.5 rounded-full bg-hi" />
      </span>
    );
  if (s === "done") return <span className="inline-flex size-3.5 items-center justify-center rounded-full bg-hi text-[8px] text-bg">✓</span>;
  if (s === "fail") return <span className="inline-flex size-3.5 items-center justify-center rounded-full border-[1.5px] border-mut text-[8px] text-mut">!</span>;
  return <span className="inline-block size-3.5 rounded-full border-[1.5px] border-dashed border-faint" />;
}

const JOBS: { id: string; s: "run" | "queue" | "done" | "fail"; title: string; dev: string; agent?: string; mem: string; time: string; why?: string }[] = [
  { id: "MITO-212", s: "run", title: "fix the flaky test in src/net.rs", dev: "desktop", agent: "claude", mem: "1.1G", time: "3m" },
  { id: "MITO-211", s: "run", title: "cargo test --release", dev: "desktop", mem: "3.8G", time: "1m" },
  { id: "MITO-210", s: "run", title: "npm ci && npm test", dev: "pixel-8", mem: "0.6G", time: "4m" },
  {
    id: "MITO-213",
    s: "queue",
    title: "make -j8",
    dev: "—",
    mem: "4.0G",
    time: "",
    why: "waiting for 4000 MB of free memory (most room: 3712 MB on laptop)",
  },
  { id: "MITO-209", s: "done", title: "add a --json flag to the CLI", dev: "laptop", agent: "codex", mem: "0.9G", time: "8m" },
  { id: "MITO-207", s: "fail", title: "pytest -x", dev: "laptop", mem: "2.0G", time: "memory_exceeded" },
];

function JobsPanel() {
  const groups = [
    { k: "run", label: "Running" },
    { k: "queue", label: "Queued" },
    { k: "done", label: "Finished" },
  ] as const;
  return (
    <div>
      <Bar>
        <span className="text-hi">Jobs</span>
        <span className="chip ml-2">All devices</span>
        <span className="chip">State</span>
        <span className="ml-auto font-mono text-[11px]">6 jobs</span>
      </Bar>
      {groups.map((g) => {
        const rows = JOBS.filter((j) => (g.k === "done" ? j.s === "done" || j.s === "fail" : j.s === g.k));
        return (
          <div key={g.k}>
            <div className="flex items-center gap-2 bg-bg-2 px-4 py-2 text-[12px] font-medium text-fg">
              {g.label}
              <span className="font-mono text-faint">{rows.length}</span>
            </div>
            {rows.map((j) => (
              <div key={j.id} className="border-t border-line px-4 py-2.5">
                <div className="flex items-center gap-3 text-[13px]">
                  <span className="w-16 shrink-0 font-mono text-[11px] text-faint">{j.id}</span>
                  <StateIcon s={j.s} />
                  <span className="truncate text-hi">{j.title}</span>
                  <span className="ml-auto hidden shrink-0 items-center gap-1.5 sm:flex">
                    {j.agent && <span className="chip">{j.agent}</span>}
                    <span className="chip">{j.dev}</span>
                    <span className="chip">{j.mem}</span>
                    {j.time && <span className="chip">{j.time}</span>}
                  </span>
                </div>
                {j.why && <p className="mt-1 pl-[92px] font-mono text-[11px] text-mut">{j.why}</p>}
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

function LoomPanel() {
  const rows = [
    { d: 0, name: "claude", task: "ship the settings page", dev: "laptop", s: "run" as const, Icon: Laptop },
    { d: 1, name: "claude", task: "write the API handler", dev: "desktop", s: "run" as const, Icon: Desktop },
    { d: 2, name: "claude", task: "explore: auth middleware", dev: "desktop", s: "done" as const, Icon: Desktop },
    { d: 1, name: "codex", task: "build the form UI", dev: "laptop", s: "run" as const, Icon: Laptop },
    { d: 1, name: "claude", task: "run the e2e suite", dev: "pixel-8", s: "queue" as const, Icon: Phone },
  ];
  return (
    <div className="grid sm:grid-cols-[1.2fr_1fr]">
      <div className="border-line sm:border-r">
        <Bar>
          <span className="text-hi">Loom</span>
          <span className="chip ml-2">group: settings-page</span>
        </Bar>
        <ul className="p-3">
          {rows.map((r, i) => (
            <li key={i} className={`flex items-center gap-2.5 rounded-lg px-2 py-2 text-[13px] ${i === 1 ? "bg-chip" : ""}`} style={{ paddingLeft: 8 + r.d * 20 }}>
              <StateIcon s={r.s} />
              <span className="text-hi">{r.name}</span>
              <span className="truncate text-mut">{r.task}</span>
              <r.Icon className="ml-auto size-3.5 shrink-0 text-faint" />
            </li>
          ))}
        </ul>
      </div>
      <div className="bg-bg-2 p-4 font-mono text-[12px] leading-relaxed">
        <p className="text-[10px] uppercase tracking-[0.16em] text-faint">claude · desktop</p>
        <p className="mt-3 text-hi">● Read src/api/settings.rs</p>
        <p className="pl-4 text-faint">└ 142 lines</p>
        <p className="mt-1 text-hi">● Edit src/api/settings.rs</p>
        <p className="pl-4 text-faint">└ +38 −4</p>
        <p className="mt-1 text-hi">● Bash cargo test settings</p>
        <p className="pl-4 text-faint">└ 12 passed</p>
        <p className="mt-2 font-sans text-[13px] text-fg">Handler done and tested. Handing back to the parent.</p>
      </div>
    </div>
  );
}

function TermPanel() {
  return (
    <div className="bg-[#0b0b0c] text-[#e5e5e5]">
      <div className="flex h-11 items-center gap-2 border-b border-white/10 px-4 font-mono text-[12px] text-white/50">
        <Terminal className="size-4" /> codex · laptop · pty 120×32
        <span className="ml-auto rounded border border-white/15 px-1.5 text-[10px]">attached from pixel-8</span>
      </div>
      <pre className="overflow-x-auto p-5 font-mono text-[12.5px] leading-[1.7]">
        <span className="text-white">codex</span>
        <span className="text-white/50"> · workspace MITO-209 · repo cloned fresh{"\n"}</span>
        <span className="text-white/25">────────────────────────────────────────{"\n\n"}</span>
        <span className="text-white/60">user  </span>add a --json flag to the CLI{"\n\n"}
        <span className="text-white/60">codex </span>I&apos;ll thread a <span className="text-white">json: bool</span> through Args.{"\n"}
        {"      "}
        <span className="text-white/40">▸ edited src/main.rs (+24 −3){"\n"}</span>
        {"      "}
        <span className="text-white/40">▸ ran cargo test (18 passed){"\n\n"}</span>
        <span className="text-white/60">user  </span>also print a trailing newline
        <span className="caret ml-0.5 inline-block h-4 w-2 translate-y-0.5 bg-white" />
      </pre>
    </div>
  );
}

function MemPanel() {
  const devs = [
    { n: "laptop", Icon: Laptop, total: 16, share: 6, jobs: [1.1, 0.9] },
    { n: "desktop", Icon: Desktop, total: 32, share: 24, jobs: [3.8, 1.1, 2.2] },
    { n: "pixel-8", Icon: Phone, total: 8, share: 2, jobs: [0.6] },
  ];
  return (
    <div>
      <Bar>
        <span className="text-hi">Memory</span>
        <span className="ml-auto font-mono text-[11px]">what Mitochondria may use, per device</span>
      </Bar>
      <ul className="divide-y divide-line">
        {devs.map((d) => {
          const used = d.jobs.reduce((a, b) => a + b, 0);
          return (
            <li key={d.n} className="px-4 py-4">
              <div className="flex items-center gap-2 text-[13px]">
                <d.Icon className="size-4 text-mut" />
                <span className="text-hi">{d.n}</span>
                <span className="ml-auto font-mono text-[12px] text-mut">
                  Mitochondria may use <span className="text-hi">{d.share} GB</span> of {d.total}
                </span>
              </div>
              <div className="relative mt-3 flex h-2.5 overflow-hidden rounded-full bg-chip">
                {d.jobs.map((j, k) => (
                  <span key={k} className="h-full border-r border-panel bg-hi" style={{ width: `${(j / d.total) * 100}%`, opacity: 1 - k * 0.25 }} />
                ))}
                <span className="absolute inset-y-0 w-0.5 bg-mut" style={{ left: `${(d.share / d.total) * 100}%` }} title="limit" />
              </div>
              <div className="mt-1.5 flex justify-between font-mono text-[10px] text-faint">
                <span>
                  {d.jobs.length} job{d.jobs.length > 1 ? "s" : ""} · {used.toFixed(1)} GB now
                </span>
                <span>limit</span>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
