import { Circle, G, Line, Path, Rect, TSpan, Text as SvgText } from "react-native-svg";
import { mix } from "../color";
import { Box, Callout, Cube, Heat, hop, HOT, IsoFrame, Label, Laptop, MARK, MONO, OK, onTop, outBack, Phone, proj, seg, Shadow, Thread, Tower, useClock, useIso, viewOf, type Mark, type V3 } from "./kit";

/* The main scene. The orchestrator on your laptop splits a job into four
   subagents and starts them all right there: memory climbs to 97% and
   the laptop runs hot. Then Mitochondria moves each subagent to a device with
   room, they work there with their output streaming home along the
   threads, and their results come back to the laptop. */

type DevKey = "laptop" | "desktop" | "macbook" | "phone";
type Dev = { name: string; gb: number; base: number; x: number; y: number; w: number; d: number; h: number };

const DEVS: Record<DevKey, Dev> = {
  laptop: { name: "your laptop", gb: 16, base: 4.4, x: 0, y: 12, w: 9.6, d: 6.6, h: 0.5 },
  // Around the laptop on the floor, so each thread leaves it its own way:
  // the desktop at the back, the MacBook to the right, the phone in front.
  desktop: { name: "desktop", gb: 32, base: 3.4, x: 5, y: -2.5, w: 4, d: 5.5, h: 8 },
  macbook: { name: "macbook", gb: 16, base: 2.6, x: 21, y: 1.5, w: 7.5, d: 5.5, h: 0.5 },
  phone: { name: "pixel-8", gb: 8, base: 1.9, x: 16, y: 15.5, w: 2.8, d: 5.2, h: 0.32 },
};
const center = (k: DevKey): [number, number] => [DEVS[k].x + DEVS[k].w / 2, DEVS[k].y + DEVS[k].d / 2];

const ORCH: V3 = [2.4, 16.3, 0.5];
const SUB = 1.7;
const GB = 2.6; // each subagent's memory
const ORCH_GB = 2.2;

type Sub = { cmd: string; tint: string; logo: Mark; home: V3; dev: DevKey; slot: V3 };
const SUBS: Sub[] = [
  { cmd: "claude", tint: "#d97757", logo: MARK.claudecode, home: [5.6, 14.6, 0.5], dev: "desktop", slot: [7, -1.05, 8] },
  { cmd: "codex", tint: "#7b7ff5", logo: MARK.codex, home: [7.9, 14.6, 0.5], dev: "macbook", slot: [24.75, 5.1, 0.5] },
  { cmd: "gemini", tint: "#4f8df5", logo: MARK.gemini, home: [5.6, 16.9, 0.5], dev: "desktop", slot: [7, 1.45, 8] },
  { cmd: "opencode", tint: "#8a8a92", logo: MARK.opencode, home: [7.9, 16.9, 0.5], dev: "phone", slot: [17.4, 18.1, 0.32] },
];

// The story, in seconds.
const LOOP = 17;
const SPAWN = (k: number) => 0.9 + k * 0.65;
const LIFT = (k: number) => 5.2 + k * 0.5;
const FLY = 1.3;
const DONE = (k: number) => 11.2 + k * 0.4;
const GONE = 13.6;
const CARD_FLY = 1.1;
const CARD_OUT = 15.8;

export const STEPS = [
  { at: 0, title: "Your laptop runs them all", text: "The orchestrator splits the job four ways and starts every subagent right here. Memory hits 97% and everything slows down." },
  { at: 5.0, title: "Mitochondria moves them out", text: "Each subagent goes to the device with the most memory left after placing it: the desktop, the MacBook, the phone." },
  { at: 8.3, title: "They work where there's room", text: "Their output streams back as it's written, so you watch all four from the laptop, which is fast again." },
  { at: 11.2, title: "Results come home", text: "Each one hands its result back to the orchestrator, and the devices give their memory back." },
] as const;
export const STILL = 9.4;
export const FLEET_LOOP = LOOP;

/* What the orchestrator is doing, as an agent would say it: a spinner and
   a verb, then the detail under a ⎿. Each step types in when it starts. */
type Thought = { at: number; say: string; detail: (t: number) => string; tone?: "hot" | "ok" };
const THOUGHTS: Thought[] = [
  { at: 0, say: "Reading the task…", detail: () => "4 READMEs · 4 subagents" },
  { at: SPAWN(0), say: "Starting ribosomes…", detail: (t) => `${SUBS.filter((_, k) => t >= SPAWN(k)).length}/4 on this laptop` },
  { at: SPAWN(3) + 0.6, say: "Out of ATP here…", detail: () => "memory 97% · swapping", tone: "hot" },
  { at: 4.3, say: "Viewing cells…", detail: () => "desktop · macbook · pixel-8" },
  {
    at: LIFT(0),
    say: "Through the membrane…",
    detail: (t) => {
      const k = Math.max(0, SUBS.findLastIndex((_, i) => t >= LIFT(i)));
      return `${SUBS[k].cmd} → ${DEVS[SUBS[k].dev].name}`;
    },
  },
  { at: LIFT(3) + FLY, say: "Ribosomes at work…", detail: () => "4 streams coming home" },
  { at: DONE(0), say: "Collecting results…", detail: (t) => `${SUBS.filter((_, k) => t >= DONE(k)).length}/4 back` },
  { at: DONE(3) + 0.5, say: "Done", detail: () => "4 READMEs · laptop is free", tone: "ok" },
];
const SPIN = ["·", "✢", "✳", "✶", "✻", "✽", "✻", "✶", "✳", "✢"];

function Bubble({ t }: { t: number }) {
  const c = useIso();
  const i = THOUGHTS.findLastIndex((s) => t >= s.at);
  const s = THOUGHTS[i];
  const typed = s.say.slice(0, Math.max(1, Math.floor((t - s.at) * 38)));
  const done = s.tone === "ok";
  // Up and to the left of the orchestrator, clear of the laptop's screen,
  // with the tail coming down onto the cube's top.
  const [cx, cy] = proj(ORCH[0], ORCH[1], ORCH[2] + 2.3);
  const w = 206, h = 58;
  const x = cx + 14 - w, y = cy - 30 - h - 14;
  const tail = `M ${x + w - 44} ${y + h} L ${cx - 2} ${cy - 22} L ${x + w - 26} ${y + h}`;
  return (
    <G fontFamily={MONO}>
      <Rect x={x + 3} y={y + 4} width={w} height={h} rx={12} fill={mix(c.hi, 7, "transparent")} />
      <Path d={tail} fill={c.panel} stroke={c.line} strokeLinejoin="round" />
      <Rect x={x} y={y} width={w} height={h} rx={12} fill={c.panel} stroke={c.line} />
      <Rect x={x + w - 46} y={y + h - 2} width={22} height={3} fill={c.panel} />
      <SvgText x={x + 12} y={y + 16} fontSize={9} fill={c.faint}>
        claude · nucleus
      </SvgText>
      <SvgText x={x + 12} y={y + 32} fontSize={11} fill={c.hi}>
        <TSpan fill={done ? OK : "#d97757"}>{done ? "✓" : SPIN[Math.floor(t * 9) % SPIN.length]}</TSpan>
        <TSpan dx={6}>{typed}</TSpan>
      </SvgText>
      <SvgText x={x + 12} y={y + 47} fontSize={10} fill={s.tone === "hot" ? HOT : c.mut}>
        <TSpan fill={c.faint}>⎿</TSpan>
        <TSpan dx={5}>{s.detail(t)}</TSpan>
      </SvgText>
    </G>
  );
}

type Pose = { at: V3; state: "work" | "done"; opacity: number; flying: boolean; where: DevKey | "laptop" };

function subPose(k: number, t: number): Pose | null {
  const s = SUBS[k];
  if (t < SPAWN(k) || t >= GONE + 0.6) return null;
  if (t < SPAWN(k) + 0.6) {
    const u = seg(t, SPAWN(k), SPAWN(k) + 0.6);
    return { at: [s.home[0], s.home[1], s.home[2] + (1 - outBack(u)) * 8], state: "work", opacity: seg(t, SPAWN(k), SPAWN(k) + 0.15), flying: false, where: "laptop" };
  }
  if (t < LIFT(k)) return { at: s.home, state: "work", opacity: 1, flying: false, where: "laptop" };
  if (t < LIFT(k) + FLY) // Hops toward the desktop pass behind the laptop's screen, so they go high enough to clear it.
    return { at: hop(s.home, s.slot, seg(t, LIFT(k), LIFT(k) + FLY), s.dev === "desktop" ? 10 : 5.5), state: "work", opacity: 1, flying: true, where: s.dev };
  if (t < DONE(k)) return { at: [s.slot[0], s.slot[1], s.slot[2] + Math.max(0, Math.sin((t - LIFT(k)) * 2.6)) * 0.1], state: "work", opacity: 1, flying: false, where: s.dev };
  const u = seg(t, GONE, GONE + 0.6);
  return { at: [s.slot[0], s.slot[1], s.slot[2] + u * 2.5], state: "done", opacity: 1 - u, flying: false, where: s.dev };
}

// A finished subagent's result: a sheet that flies home to the laptop.
function cardPose(k: number, t: number): { at: V3; opacity: number; flying: boolean } | null {
  const s = SUBS[k];
  const t0 = DONE(k) + 0.35;
  if (t < t0 || t >= CARD_OUT + 0.6) return null;
  const rest: V3 = [5.2, 16.2, 0.5 + k * 0.16];
  const from: V3 = [s.slot[0], s.slot[1], s.slot[2] + SUB];
  const o = 1 - seg(t, CARD_OUT, CARD_OUT + 0.6);
  if (t < t0 + CARD_FLY) return { at: hop(from, rest, seg(t, t0, t0 + CARD_FLY), s.dev === "desktop" ? 7.5 : 4.5), opacity: o, flying: true };
  return { at: rest, opacity: o, flying: false };
}

function Card({ at: [x, y, z], opacity }: { at: V3; opacity: number }) {
  const c = useIso();
  const [w, d] = [1.1, 0.8];
  return (
    <G opacity={opacity}>
      <Box from={[x - w, y - d, z]} to={[x + w, y + d, z + 0.14]} top={c.panel} />
      <G transform={onTop(x - w + 0.25, y - d + 0.2, z + 0.14)} strokeLinecap="round" strokeWidth={1.6}>
        <Line x1={0} x2={13} y1={2} y2={2} stroke={OK} />
        <Line x1={0} x2={18} y1={6.5} y2={6.5} stroke={OK} />
        <Line x1={0} x2={9} y1={11} y2={11} stroke={HOT} />
        <Line x1={0} x2={15} y1={15.5} y2={15.5} stroke={c.chip2} />
      </G>
    </G>
  );
}

const VIEW = viewOf(
  [
    [DEVS.laptop.x, DEVS.laptop.y + DEVS.laptop.d, 0],
    [DEVS.laptop.x, DEVS.laptop.y, 7.6],
    [DEVS.desktop.x, DEVS.desktop.y, DEVS.desktop.h + 3.5],
    [DEVS.macbook.x + DEVS.macbook.w, DEVS.macbook.y, 0],
    [DEVS.macbook.x + DEVS.macbook.w, DEVS.macbook.y + DEVS.macbook.d, 0],
    [DEVS.phone.x, DEVS.phone.y + DEVS.phone.d, 0],
    [DEVS.phone.x + DEVS.phone.w, DEVS.phone.y + DEVS.phone.d, 0],
  ],
  [14, 60, 60, 160],
);

export function FleetArt({ run = true }: { run?: boolean }) {
  const t = useClock(FLEET_LOOP, STILL, run);
  return (
    <IsoFrame view={VIEW} t={t} label="Subagents overload your laptop, then move to your other devices">
      <Fleet t={t} />
    </IsoFrame>
  );
}

function Fleet({ t }: { t: number }) {
  const subs = SUBS.map((_, k) => subPose(k, t));
  const cards = SUBS.map((_, k) => cardPose(k, t));

  const on = (k: DevKey) => subs.filter((p) => p && !p.flying && p.where === k).length;
  const lapSubs = subs.filter((p) => p && p.where === "laptop").length;
  const lapUsed = Math.min(DEVS.laptop.gb * 0.97, DEVS.laptop.base + ORCH_GB + lapSubs * GB);
  const lapPct = lapUsed / DEVS.laptop.gb;
  const hot = lapPct > 0.85;

  const hotThreads = new Set<DevKey>();
  subs.forEach((p, k) => p?.flying && hotThreads.add(SUBS[k].dev));
  cards.forEach((c, k) => c?.flying && hotThreads.add(SUBS[k].dev));

  // What the laptop's screen says.
  const placed = subs.filter((p) => p && p.where !== "laptop").length;
  const done = SUBS.filter((_, k) => t >= DONE(k)).length;
  let lines: [string, string][];
  if (t < SPAWN(0)) lines = [["orchestrator", "#8b8b92"], ["$ plan: 4 subagents", "#ececec"]];
  else if (lapSubs < 4 && t < LIFT(0)) lines = [["orchestrator", "#8b8b92"], [`spawning ${lapSubs}/4`, "#ececec"]];
  else if (t < LIFT(0)) lines = [[`memory ${Math.round(lapPct * 100)}%`, HOT], ["swapping…", HOT], ["everything is slow", "#8b8b92"]];
  else if (t < LIFT(3) + FLY) lines = [["nucleus: moving them", "#8b8b92"], [`${placed}/4 moved`, "#ececec"], ...(placed ? ([[`→ ${DEVS[SUBS[placed - 1].dev].name}`, OK]] as [string, string][]) : [])];
  else if (t < DONE(0)) lines = [["4 running elsewhere", "#ececec"], [`memory ${Math.round(lapPct * 100)}% · fast`, OK]];
  else lines = [[`results in: ${done}/4`, "#ececec"], ...(done === 4 ? ([["✓ carrying on", OK]] as [string, string][]) : [])];

  const draws: { key: string; depth: number; node: React.ReactNode }[] = [];
  subs.forEach((p, k) => {
    if (!p) return;
    draws.push({ key: `s${k}`, depth: p.at[0] + p.at[1] + p.at[2] * 0.01, node: <Cube at={p.at} size={SUB} tint={SUBS[k].tint} logo={SUBS[k].logo} state={p.state} opacity={p.opacity} /> });
  });
  cards.forEach((c, k) => {
    if (!c) return;
    draws.push({ key: `c${k}`, depth: c.at[0] + c.at[1] + c.at[2] * 0.01, node: <Card at={c.at} opacity={c.opacity} /> });
  });
  draws.push({ key: "orch", depth: ORCH[0] + ORCH[1], node: <Cube at={ORCH} size={2.3} tint="ink" logo={MARK.claudecode} state={t >= LIFT(3) + FLY && t < DONE(3) + 1.5 ? "idle" : "work"} /> });
  draws.sort((a, b) => a.depth - b.depth);

  // Output streaming home while a subagent works away from the laptop.
  const home = center("laptop");
  const dots: React.ReactNode[] = [];
  subs.forEach((p, k) => {
    if (!p || p.flying || p.where === "laptop" || p.state !== "work") return;
    const from = center(SUBS[k].dev);
    for (let i = 0; i < 2; i++) {
      const u = 0.18 + ((t * 0.5 + i * 0.5 + k * 0.17) % 1) * 0.64;
      const [x, y] = proj(from[0] + (home[0] - from[0]) * u, from[1] + (home[1] - from[1]) * u, 0);
      dots.push(<Circle key={`${k}-${i}`} cx={x} cy={y} r={2.2} fill={SUBS[k].tint} opacity={Math.sin(Math.PI * ((u - 0.18) / 0.64)) * 0.9} />);
    }
  });

  const lap = DEVS.laptop;
  return (
    <G>
      {(["desktop", "macbook", "phone"] as DevKey[]).map((k) => (
        <Thread key={k} a={home} b={center(k)} from={DEVS.laptop} to={DEVS[k]} hot={hotThreads.has(k)} />
      ))}
      {dots}
      {subs.map((p, k) => p && (p.flying || p.at[2] > SUBS[k].home[2] + 0.3) && <Shadow key={k} at={p.at} r={SUB / 2 + 0.1} opacity={p.opacity} />)}
      {cards.map((c, k) => c?.flying && <Shadow key={`c${k}`} at={c.at} r={1} opacity={c.opacity} />)}

      <Tower {...DEVS.desktop} busy={on("desktop") > 0} dim={t < LIFT(0) - 0.2} />
      <Laptop {...lap} lines={lines} hot={hot} />
      <Laptop {...DEVS.macbook} dim={t < LIFT(0) - 0.2} lines={on("macbook") ? [["codex · working", "#ececec"], ["▍", OK]] : [["idle", "#6b6b72"]]} />
      <Phone {...DEVS.phone} busy={on("phone") > 0} dim={t < LIFT(0) - 0.2} />

      {draws.map((d) => (
        <G key={d.key}>{d.node}</G>
      ))}

      <Heat at={[lap.x + lap.w / 2 + 1.5, lap.y, 6.6]} show={hot} />

      <Callout at={[4.75, 17.75, 1.2]} dx={-70} dy={34} show={t > SPAWN(1) && t < LIFT(0)}>
        4 subagents
      </Callout>

      <Bubble t={t} />

      {(Object.keys(DEVS) as DevKey[]).map((k) => {
        const d = DEVS[k];
        const used = k === "laptop" ? lapUsed : d.base + on(k) * GB;
        const idle = k !== "laptop" && on(k) === 0;
        const sub = k === "laptop" ? `${Math.round(lapPct * 100)}% memory used` : idle ? `idle · ${(d.gb - used).toFixed(1)} GB free` : `${(d.gb - used).toFixed(1)} GB free`;
        return <Label key={k} at={[d.x + d.w, d.y + d.d, 0]} name={d.name} sub={sub} pct={used / d.gb} warn={k === "laptop" && hot} />;
      })}
    </G>
  );
}
