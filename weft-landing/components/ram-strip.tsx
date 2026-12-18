"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { AGENT_NAME, AgentMark, type AgentKey } from "./agent-mark";
import { MARKS } from "./platform-marks";

/**
 * The hero's picture of the headline. "Without Weft": one laptop running
 * every agent at 94% memory while the other machines idle. "With Weft": the
 * agents spread to the idle machines and every bar levels out. Switches by
 * itself, pauses on hover, and holds on "with" for reduced motion.
 */

type Os = keyof typeof MARKS;
type Dev = { name: string; os: Os; total: number; base: number; agents: Record<Mode, AgentKey[]> };
type Mode = "without" | "with";

const AGENT_GB: Record<AgentKey, number> = { claude: 2.6, codex: 2.2, gemini: 2.4, antigravity: 2.4, opencode: 1.8 };

const DEVICES: Dev[] = [
  { name: "your laptop", os: "windows", total: 16, base: 5.1, agents: { without: ["claude", "codex", "gemini", "opencode"], with: [] } },
  { name: "desktop", os: "linux", total: 32, base: 3.2, agents: { without: [], with: ["claude", "codex"] } },
  { name: "macbook", os: "mac", total: 16, base: 2.4, agents: { without: [], with: ["gemini"] } },
  { name: "pixel-8", os: "android", total: 8, base: 1.6, agents: { without: [], with: ["opencode"] } },
];

const used = (d: Dev, m: Mode) => Math.min(d.total * 0.97, d.base + d.agents[m].reduce((n, a) => n + AGENT_GB[a], 0));

function DeviceCard({ d, mode }: { d: Dev; mode: Mode }) {
  const Mark = MARKS[d.os];
  const u = used(d, mode);
  const pct = Math.round((u / d.total) * 100);
  const hot = pct >= 85;
  const idle = d.agents[mode].length === 0 && d.name !== "your laptop";
  return (
    <div className="ram-card">
      <div className="flex items-center gap-2">
        <Mark size={16} className="text-hi" />
        <span className="text-[14px] font-medium text-hi">{d.name}</span>
        <span className="ml-auto font-mono text-[11px] text-faint">{d.total} GB</span>
      </div>

      <div className="ram-bar mt-3.5">
        <span className={`ram-fill ${hot ? "hot" : ""}`} style={{ width: `${pct}%` }} />
      </div>
      <div className="mt-2 flex items-baseline justify-between font-mono text-[11px]">
        <span className={hot ? "text-[#d4553c]" : "text-mut"}>{pct}% used</span>
        <span className="text-faint">{(d.total - u).toFixed(1)} GB free</span>
      </div>

      <div className="mt-3.5 flex min-h-[64px] flex-wrap content-start gap-1.5">
        {d.agents[mode].map((a, i) => (
          <span key={`${mode}-${a}`} className="ram-agent" style={{ animationDelay: `${120 + i * 90}ms` }}>
            <AgentMark agent={a} size={13} />
            {AGENT_NAME[a]}
          </span>
        ))}
        {idle && <span className="ram-idle">idle</span>}
        {!idle && d.agents[mode].length === 0 && <span className="ram-idle">just you, and it&apos;s fast</span>}
      </div>
    </div>
  );
}

const noop = () => () => {};
const prefersStill = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export function RamStrip() {
  const [chosen, setMode] = useState<Mode>("without");
  const [paused, setPaused] = useState(false);
  const still = useSyncExternalStore(noop, prefersStill, () => false);
  const mode: Mode = still && !paused ? "with" : chosen;

  useEffect(() => {
    if (still || paused) return;
    const t = setInterval(() => setMode((m) => (m === "without" ? "with" : "without")), 3800);
    return () => clearInterval(t);
  }, [paused, still]);

  const idleGb = DEVICES.slice(1).reduce((n, d) => n + d.total - used(d, "without"), 0);

  return (
    <div className="mx-auto mt-16 max-w-[1040px]" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
      <div className="flex flex-col items-center gap-3 sm:flex-row sm:justify-between">
        <div className="ram-switch" role="tablist" aria-label="Compare">
          {(["without", "with"] as const).map((m) => (
            <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => setMode(m)} className={mode === m ? "on" : ""}>
              {m === "without" ? "Without Weft" : "With Weft"}
            </button>
          ))}
        </div>
        <p className="text-[13.5px] text-mut" aria-live="polite">
          {mode === "without" ? (
            <>
              One laptop runs every agent. <span className="text-hi">{Math.round(idleGb)} GB</span> sits idle elsewhere.
            </>
          ) : (
            <>Each agent runs where there&apos;s room. Your laptop is yours again.</>
          )}
        </p>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        {DEVICES.map((d) => (
          <DeviceCard key={d.name} d={d} mode={mode} />
        ))}
      </div>
    </div>
  );
}
