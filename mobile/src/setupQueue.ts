// What's being set up on this phone, in order: Ubuntu (the Linux box), then
// coding agents, one at a time. Only the decisions live here, so they can be
// checked without a phone; setup.tsx carries them out.
import { AGENT_OPTIONS, agentOption, type AgentKind } from "./agents.ts";

export type Kind = "box" | AgentKind;
export type ItemPhase = "waiting" | "submitting" | "running" | "done" | "failed";
export interface Item {
  kind: Kind;
  phase: ItemPhase;
  jobId?: string;
  /** Why its job hasn't started yet. */
  why?: string;
  lines: string[];
  /** Steps its installer has announced so far. */
  steps?: number;
  error?: string;
}

export interface Env {
  boxInstalled: boolean;
  boxPhase: string;
  boxError: string | null;
  /** Looks in a row at which Ubuntu was neither there nor being installed. */
  boxIdlePolls: number;
  /** The phone is online and takes jobs in its box. */
  boxReady: boolean;
  /** Agents the phone has. */
  have: Set<string>;
}

export type Step =
  | { do: "startBox" }
  | { do: "submit"; kind: AgentKind }
  | { do: "done"; kind: Kind }
  | { do: "fail"; kind: Kind; error: string };

export interface Choice { box: boolean; agents: AgentKind[] }

/** Tap a choice. Agents live in Ubuntu: choosing one brings it, dropping it drops them. */
export function pick(c: Choice, kind: Kind): Choice {
  if (kind === "box") return c.box ? { box: false, agents: [] } : { ...c, box: true };
  return c.agents.includes(kind)
    ? { ...c, agents: c.agents.filter((k) => k !== kind) }
    : { box: true, agents: AGENT_OPTIONS.map((a) => a.kind).filter((k) => k === kind || c.agents.includes(k)) };
}

export const active = (i: Item) => i.phase === "waiting" || i.phase === "submitting" || i.phase === "running";

/** Add agents (and Ubuntu, if it isn't there) to the queue; what's already under way stays as it is. */
export function begin(q: Item[], agents: AgentKind[], boxInstalled: boolean): Item[] {
  const fresh = (kind: Kind): Item => ({ kind, phase: "waiting", lines: [] });
  const busy = (kind: Kind) => q.some((i) => i.kind === kind && active(i));
  const add = agents.filter((k) => !busy(k));
  const keep = q.filter((i) => !add.includes(i.kind as AgentKind));
  if (boxInstalled || busy("box")) return [...keep, ...add.map(fresh)];
  return [fresh("box"), ...keep.filter((i) => i.kind !== "box"), ...add.map(fresh)];
}

export function patch(q: Item[], kind: Kind, p: Partial<Item>): Item[] {
  return q.map((i) => (i.kind === kind ? { ...i, ...p } : i));
}

/** The next thing to do, or null to keep waiting. */
export function nextStep(q: Item[], env: Env): Step | null {
  const cur = q.find(active);
  if (!cur) return null;
  if (cur.kind === "box") {
    if (env.boxInstalled) return { do: "done", kind: "box" };
    if (cur.phase === "waiting") return { do: "startBox" };
    if (env.boxError) return { do: "fail", kind: "box", error: env.boxError };
    if (env.boxPhase === "idle" && env.boxIdlePolls >= 4) return { do: "fail", kind: "box", error: "The Ubuntu install was cancelled." };
    return null;
  }
  if (cur.phase !== "waiting") return null;
  if (env.have.has(cur.kind)) return { do: "done", kind: cur.kind };
  if (!env.boxInstalled) return { do: "fail", kind: cur.kind, error: "It needs Ubuntu, which isn't installed." };
  return env.boxReady ? { do: "submit", kind: cur.kind } : null;
}

/** What to carry on with if the app is closed now. */
export const pending = (q: Item[]): Kind[] => q.filter(active).map((i) => i.kind);

export function resume(raw: string | null): Item[] {
  try {
    const kinds: unknown = JSON.parse(raw ?? "[]");
    if (!Array.isArray(kinds)) return [];
    return kinds.filter((k): k is Kind => k === "box" || (typeof k === "string" && !!agentOption(k))).map((kind) => ({ kind, phase: "waiting", lines: [] }));
  } catch {
    return [];
  }
}

/** How far the whole queue is, 0 to 1. Ubuntu's download is measured; an agent's install can only be guessed at. */
export function overall(q: Item[], box: { phase: string; bytesDone: number; bytesTotal: number } | null): number {
  if (!q.length) return 0;
  const of = (i: Item) => {
    if (!active(i)) return 1;
    if (i.kind === "box" && i.phase === "running" && box) {
      if (box.phase === "downloading") return box.bytesTotal ? (box.bytesDone / box.bytesTotal) * 0.7 : 0.05;
      if (box.phase === "verifying") return 0.75;
      if (box.phase === "unpacking") return 0.85;
      return 0.02;
    }
    if (i.phase === "running") {
      return Math.min(0.85, 0.15 + (i.steps ?? 0) * 0.2);
    }
    return 0;
  };
  return q.reduce((n, i) => n + of(i), 0) / q.length;
}
