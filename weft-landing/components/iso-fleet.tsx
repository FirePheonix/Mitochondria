"use client";

import { useEffect, useRef, useState } from "react";

/* An isometric drawing of a small fleet: your laptop, a desktop tower, a
   MacBook and a phone on one floor, joined by threads. Agent cubes drop
   onto the laptop as you start them, hop along a thread to a machine with
   room, work there, then finish and float off. Hand-drawn SVG: a 3D point
   (x down-right, y down-left, z up) becomes a 2D one with an isometric
   projection, and each box is its three visible faces in the page's tones.
   Runs only on screen; holds one still frame for reduced motion. */

const S = 13;
type V3 = [number, number, number];

const px = (x: number, y: number, z: number): [number, number] => [(x - y) * 0.866 * S, (x + y) * 0.5 * S - z * S];
const pts = (...v: V3[]) => v.map((p) => px(...p).map((n) => n.toFixed(1)).join(",")).join(" ");
// Lay local 2D drawing flat on a top face, or upright on a front (y) face.
const onTop = (x: number, y: number, z: number) => `matrix(0.866 0.5 -0.866 0.5 ${px(x, y, z).join(" ")})`;
const onFront = (x: number, y: number, z: number) => `matrix(0.866 0.5 0 1 ${px(x, y, z).join(" ")})`;

const LINE = "color-mix(in oklab, var(--hi) 26%, transparent)";
const TOP = "color-mix(in oklab, var(--hi) 4%, var(--panel))";
const RIGHT = "color-mix(in oklab, var(--hi) 15%, var(--panel))";
const FRONT = "color-mix(in oklab, var(--hi) 9%, var(--panel))";
const SCREEN = "#0e0e10";
const OK = "#34c77b";

function Box({ from: [x0, y0, z0], to: [x1, y1, z1], top = TOP, right = RIGHT, front = FRONT, stroke = LINE }: { from: V3; to: V3; top?: string; right?: string; front?: string; stroke?: string }) {
  return (
    <g stroke={stroke} strokeLinejoin="round" strokeWidth={1}>
      <polygon fill={right} points={pts([x1, y0, z1], [x1, y1, z1], [x1, y1, z0], [x1, y0, z0])} />
      <polygon fill={front} points={pts([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0])} />
      <polygon fill={top} points={pts([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1])} />
    </g>
  );
}

/* ---------------- the fleet ---------------- */

type DevKey = "laptop" | "desktop" | "macbook" | "phone";
type Dev = { key: DevKey; name: string; gb: number; base: number; x: number; y: number; w: number; d: number; h: number };

const DEVS: Record<DevKey, Dev> = {
  laptop: { key: "laptop", name: "your laptop", gb: 16, base: 5.6, x: 0, y: 12, w: 9, d: 6.5, h: 0.5 },
  desktop: { key: "desktop", name: "desktop", gb: 32, base: 3.4, x: 10.5, y: 3.5, w: 4, d: 5.5, h: 8 },
  macbook: { key: "macbook", name: "macbook", gb: 16, base: 2.6, x: 17.5, y: -2.5, w: 7.5, d: 5.5, h: 0.5 },
  phone: { key: "phone", name: "pixel-8", gb: 8, base: 1.9, x: 27.5, y: -8.5, w: 2.8, d: 5.2, h: 0.32 },
};

const C = 1.9; // agent cube size
type Slot = { dev: DevKey; x: number; y: number; z: number };
const HOME: Slot = { dev: "laptop", x: 5.6, y: 16.3, z: 0.5 };
const SLOTS: Slot[] = [
  { dev: "desktop", x: 12.5, y: 5, z: 8 },
  { dev: "macbook", x: 21.6, y: 1.4, z: 0.5 },
  { dev: "desktop", x: 12.5, y: 7.4, z: 8 },
  { dev: "phone", x: 28.9, y: -5.9, z: 0.32 },
];

type Agent = { key: string; cmd: string; tint: string; logo: string };
const AGENTS: Agent[] = [
  { key: "claude", cmd: "claude", tint: "#d97757", logo: "/agents/claudecode-color.svg" },
  { key: "codex", cmd: "codex", tint: "#7b7ff5", logo: "/agents/codex-color.svg" },
  { key: "gemini", cmd: "gemini", tint: "#4f8df5", logo: "/agents/gemini-color.svg" },
  { key: "claude2", cmd: "claude", tint: "#d97757", logo: "/agents/claudecode-color.svg" },
  { key: "opencode", cmd: "opencode", tint: "#8a8a92", logo: "/agents/opencode.svg" },
];

// One job's life, in seconds from its start.
const GAP = 2.3;
const T = { drop: 0.7, sit: 1.5, fly: 2.8, done: 8.6, gone: 9.1, end: 10 };
const STILL = GAP * 6 + 1.0;

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const outBack = (t: number) => 1 + 2.2 * Math.pow(t - 1, 3) + 1.2 * Math.pow(t - 1, 2);
const clamp = (t: number) => Math.min(1, Math.max(0, t));

type Cube = { k: number; agent: Agent; slot: Slot; x: number; y: number; z: number; opacity: number; phase: "drop" | "sit" | "fly" | "work" | "done"; age: number };

function cubeAt(k: number, t: number): Cube | null {
  const age = t - k * GAP;
  if (age < 0 || age >= T.end) return null;
  const agent = AGENTS[k % AGENTS.length];
  const slot = SLOTS[k % SLOTS.length];
  if (age < T.drop) {
    const u = clamp(age / T.drop);
    return { k, agent, slot, x: HOME.x, y: HOME.y, z: HOME.z + (1 - outBack(u)) * 9, opacity: clamp(age / 0.2), phase: "drop", age };
  }
  if (age < T.sit) return { k, agent, slot, x: HOME.x, y: HOME.y, z: HOME.z, opacity: 1, phase: "sit", age };
  if (age < T.fly) {
    const u = ease(clamp((age - T.sit) / (T.fly - T.sit)));
    const z = HOME.z + (slot.z - HOME.z) * u + Math.sin(Math.PI * u) * 5.5;
    return { k, agent, slot, x: HOME.x + (slot.x - HOME.x) * u, y: HOME.y + (slot.y - HOME.y) * u, z, opacity: 1, phase: "fly", age };
  }
  if (age < T.done) return { k, agent, slot, x: slot.x, y: slot.y, z: slot.z + Math.max(0, Math.sin((age - T.fly) * 2.4)) * 0.12, opacity: 1, phase: "work", age };
  const u = clamp((age - T.gone) / (T.end - T.gone));
  return { k, agent, slot, x: slot.x, y: slot.y, z: slot.z + u * 3, opacity: 1 - u, phase: "done", age };
}

function cubesAt(t: number) {
  const out: Cube[] = [];
  for (let k = Math.max(0, Math.floor((t - T.end) / GAP)); k <= Math.floor(t / GAP); k++) {
    const c = cubeAt(k, t);
    if (c) out.push(c);
  }
  return out;
}

/* ---------------- drawing ---------------- */

function AgentCube({ c }: { c: Cube }) {
  const h = C / 2;
  const [x0, y0, z0] = [c.x - h, c.y - h, c.z];
  const done = c.phase === "done";
  const tint = done ? OK : c.agent.tint;
  const top = `color-mix(in oklab, ${tint} ${done ? 38 : 20}%, var(--panel))`;
  const right = `color-mix(in oklab, ${tint} 34%, color-mix(in oklab, var(--hi) 14%, var(--panel)))`;
  const front = `color-mix(in oklab, ${tint} 26%, color-mix(in oklab, var(--hi) 8%, var(--panel)))`;
  const L = C * S;
  return (
    <g opacity={c.opacity}>
      <Box from={[x0, y0, z0]} to={[x0 + C, y0 + C, z0 + C]} top={top} right={right} front={front} stroke={`color-mix(in oklab, ${tint} 45%, transparent)`} />
      <g transform={onTop(x0, y0, z0 + C)}>
        <image href={c.agent.logo} x={L * 0.24} y={L * 0.24} width={L * 0.52} height={L * 0.52} />
        {c.phase === "work" && (
          <circle cx={L / 2} cy={L / 2} r={L * 0.42} fill="none" stroke={tint} strokeWidth={1.4} strokeDasharray={`${L * 0.5} ${L * 2.2}`} strokeLinecap="round">
            <animateTransform attributeName="transform" type="rotate" from={`0 ${L / 2} ${L / 2}`} to={`360 ${L / 2} ${L / 2}`} dur="1.1s" repeatCount="indefinite" />
          </circle>
        )}
      </g>
    </g>
  );
}

function Shadow({ c }: { c: Cube }) {
  if (c.phase !== "fly" && c.phase !== "drop") return null;
  const h = C / 2 + 0.15;
  return <polygon points={pts([c.x - h, c.y - h, 0], [c.x + h, c.y - h, 0], [c.x + h, c.y + h, 0], [c.x - h, c.y + h, 0])} fill="var(--hi)" opacity={0.07 * c.opacity} />;
}

function Laptop({ d, lines }: { d: Dev; lines: [string, string][] }) {
  const { x, y, w, d: dp } = d;
  const SH = 5.6;
  return (
    <g>
      <Box from={[x, y, 0]} to={[x + w, y + dp, 0.5]} />
      {/* keyboard and trackpad, flat on the base */}
      <polygon points={pts([x + 0.7, y + 0.9, 0.5], [x + w - 0.7, y + 0.9, 0.5], [x + w - 0.7, y + 3.6, 0.5], [x + 0.7, y + 3.6, 0.5])} fill="var(--chip-2)" />
      <Box from={[x, y - 0.35, 0.5]} to={[x + w, y, 0.5 + SH]} />
      <polygon points={pts([x + 0.35, y, 0.5 + SH - 0.35], [x + w - 0.35, y, 0.5 + SH - 0.35], [x + w - 0.35, y, 0.85], [x + 0.35, y, 0.85])} fill={SCREEN} />
      <g transform={onFront(x + 0.75, y, 0.5 + SH - 0.75)} fontFamily="var(--font-geist-mono), monospace" fontSize={8.2} style={{ letterSpacing: 0 }}>
        {lines.map(([text, color], i) => (
          <text key={i} y={11 + i * 12} fill={color}>
            {text}
          </text>
        ))}
      </g>
    </g>
  );
}

function Tower({ d, busy }: { d: Dev; busy: boolean }) {
  const { x, y, w, d: dp, h } = d;
  return (
    <g>
      <Box from={[x, y, 0]} to={[x + w, y + dp, h]} />
      <g transform={onFront(x, y + dp, h)} stroke={LINE} strokeLinecap="round">
        {[0, 1, 2, 3, 4].map((i) => (
          <line key={i} x1={S * 0.8} x2={S * (w - 0.8)} y1={S * (1.2 + i * 0.45)} y2={S * (1.2 + i * 0.45)} />
        ))}
        <circle cx={S * (w - 0.8)} cy={S * 0.6} r={2.2} fill={busy ? OK : "var(--chip-2)"} stroke="none" />
      </g>
    </g>
  );
}

function Phone({ d, busy }: { d: Dev; busy: boolean }) {
  const { x, y, w, d: dp, h } = d;
  return (
    <g>
      <Box from={[x, y, 0]} to={[x + w, y + dp, h]} />
      <polygon points={pts([x + 0.22, y + 0.3, h], [x + w - 0.22, y + 0.3, h], [x + w - 0.22, y + dp - 0.3, h], [x + 0.22, y + dp - 0.3, h])} fill={busy ? "#14171a" : SCREEN} />
    </g>
  );
}

function Label({ d, free, sub }: { d: Dev; free: number; sub?: string }) {
  // Under the device, on the floor, so flying cubes never cover it.
  const [cx, cy] = px(d.x + d.w, d.y + d.d, 0);
  const pct = 1 - free / d.gb;
  return (
    <g transform={`translate(${cx} ${cy + 26})`} textAnchor="middle" style={{ letterSpacing: 0 }}>
      <text y={0} fontSize={12.5} fontWeight={500} fill="var(--hi)">
        {d.name}
      </text>
      <text y={16} fontSize={10.5} fontFamily="var(--font-geist-mono), monospace" fill="var(--mut)">
        {sub ?? `${free.toFixed(1)} GB free`}
      </text>
      <rect x={-28} y={24} width={56} height={3} rx={1.5} fill="var(--chip-2)" />
      <rect x={-28} y={24} width={56 * pct} height={3} rx={1.5} fill="var(--hi)" opacity={0.7} style={{ transition: "width .5s ease" }} />
    </g>
  );
}

// The drawing's extent, from every device corner and the highest hop.
const VIEW = (() => {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const d of Object.values(DEVS)) {
    for (const [x, y, z] of [
      [d.x, d.y, 0],
      [d.x + d.w, d.y, 0],
      [d.x, d.y + d.d, 0],
      [d.x + d.w, d.y + d.d, 0],
      [d.x, d.y, Math.max(d.h, 6.1)],
      [d.x + d.w / 2, d.y + d.d / 2, d.h + C + 0.6],
    ] as V3[]) {
      const [a, b] = px(x, y, z);
      xs.push(a);
      ys.push(b);
    }
  }
  const pad = 30;
  const minY = Math.min(...ys) - 12;
  return `${(Math.min(...xs) - pad).toFixed(0)} ${minY.toFixed(0)} ${(Math.max(...xs) - Math.min(...xs) + pad * 2).toFixed(0)} ${(Math.max(...ys) - minY + 64).toFixed(0)}`;
})();

export function IsoFleet() {
  const ref = useRef<SVGSVGElement>(null);
  const [t, setT] = useState(STILL);

  useEffect(() => {
    const el = ref.current;
    if (!el || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      el?.pauseAnimations();
      return;
    }
    let raf = 0;
    let last = 0;
    let clock = STILL;
    let visible = false;
    const frame = (now: number) => {
      if (last) clock += Math.min(0.1, (now - last) / 1000);
      last = now;
      setT(clock);
      raf = requestAnimationFrame(frame);
    };
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      cancelAnimationFrame(raf);
      last = 0;
      if (visible) {
        el.unpauseAnimations();
        raf = requestAnimationFrame(frame);
      } else el.pauseAnimations();
    });
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  }, []);

  const cubes = cubesAt(t);
  const working = (dev: DevKey) => cubes.filter((c) => c.slot.dev === dev && (c.phase === "work" || c.phase === "done")).length;
  const flyingTo = new Set(cubes.filter((c) => c.phase === "fly").map((c) => c.slot.dev));

  // What the laptop's screen says: the newest job's command, typed.
  const newest = cubes.filter((c) => c.phase === "drop" || c.phase === "sit" || c.phase === "fly").at(-1);
  const lines: [string, string][] = [["weft · 3 devices", "#8b8b92"]];
  if (newest) {
    const cmd = `$ weft agent ${newest.agent.cmd}`;
    lines.push([cmd.slice(0, Math.floor(newest.age / 0.045)), "#ececec"]);
    if (newest.phase === "fly") lines.push([`→ ${DEVS[newest.slot.dev].name}`, OK]);
  } else lines.push(["$", "#ececec"]);

  const home = px(HOME.x, HOME.y, 0);
  const order: DevKey[] = (["desktop", "laptop", "macbook", "phone"] as DevKey[]).sort((a, b) => DEVS[a].x + DEVS[a].y - (DEVS[b].x + DEVS[b].y));

  return (
    <svg ref={ref} viewBox={VIEW} role="img" aria-label="Agents leave your laptop and run on your other devices" className="mx-auto block h-auto w-full max-w-[980px]" fill="none">
      {/* threads on the floor, from the laptop to each device */}
      {(Object.keys(DEVS) as DevKey[])
        .filter((k) => k !== "laptop")
        .map((k) => {
          const d = DEVS[k];
          const [ex, ey] = px(d.x + d.w / 2, d.y + d.d / 2, 0);
          const hot = flyingTo.has(k);
          return (
            <line key={k} x1={home[0]} y1={home[1]} x2={ex} y2={ey} stroke={hot ? "var(--hi)" : LINE} strokeOpacity={hot ? 0.55 : 1} strokeWidth={1.2} strokeDasharray="3 5" className="iso-thread" />
          );
        })}
      {cubes.map((c) => (
        <Shadow key={`s${c.k}`} c={c} />
      ))}

      {order.map((k) => {
        const d = DEVS[k];
        if (k === "laptop") return <Laptop key={k} d={d} lines={lines} />;
        if (k === "macbook") {
          const job = cubes.find((c) => c.slot.dev === "macbook" && c.phase === "work");
          return <Laptop key={k} d={d} lines={job ? [[`${job.agent.cmd} · working`, "#ececec"], ["▍", OK]] : [["idle", "#6b6b72"]]} />;
        }
        if (k === "desktop") return <Tower key={k} d={d} busy={working(k) > 0} />;
        return <Phone key={k} d={d} busy={working(k) > 0} />;
      })}

      {[...cubes]
        .sort((a, b) => a.x + a.y - (b.x + b.y) || a.z - b.z)
        .map((c) => (
          <AgentCube key={c.k} c={c} />
        ))}

      {(Object.keys(DEVS) as DevKey[]).map((k) => {
        const d = DEVS[k];
        const free = d.gb - d.base - working(k) * 2.4;
        return <Label key={k} d={d} free={free} sub={k === "laptop" ? `${free.toFixed(1)} GB free · fast` : undefined} />;
      })}
    </svg>
  );
}

export function FleetSection() {
  return (
    <section id="placement" className="rule scroll-mt-16">
      <div className="pad reveal py-16 sm:py-20">
        <div className="label">placement</div>
        <h2 className="h-sec mt-5 max-w-3xl">
          Start it here.
          <br />
          <span className="dim">It runs over there.</span>
        </h2>
        <p className="lede mt-5 max-w-xl">
          Every agent you start leaves your laptop for the machine with the most memory to spare. When it finishes, the room goes back to the pool.
        </p>
      </div>
      <div className="px-4 pb-16 sm:px-10 sm:pb-20">
        <IsoFleet />
      </div>
    </section>
  );
}
