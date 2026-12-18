// What a terminal can run, and the helpers the Terminals tab and the job screen share.
// Mirrors the desktop Terminals page (desktop/ui/src/pages/Terminals.tsx).
import { gb } from "./theme";
import type { DeviceView, Job } from "./types";

export interface Program { id: string; label: string; agent?: string }

export const PROGRAMS: Program[] = [
  { id: "claude", label: "Claude Code", agent: "claude" },
  { id: "codex", label: "Codex", agent: "codex" },
  { id: "gemini", label: "Gemini CLI", agent: "gemini" },
  { id: "opencode", label: "OpenCode", agent: "opencode" },
  { id: "shell", label: "Shell" },
];

/** A phone-sized terminal. */
export const PHONE_COLS = 80;
export const PHONE_ROWS = 30;

const AGENT_NAMES: Record<string, string> = { claude: "Claude Code", codex: "Codex", gemini: "Gemini CLI", opencode: "OpenCode", aider: "Aider" };
export const agentName = (a: string) => AGENT_NAMES[a] ?? a;

/** The command a terminal job runs. Agents start from the path the device reported, when it reported one. */
export function scriptFor(p: Program, dv: DeviceView | undefined): string {
  const win = dv?.info.platform === "windows";
  if (!p.agent) return win ? "powershell -NoLogo" : "command -v bash >/dev/null 2>&1 && exec bash -l || exec sh -l";
  const path = dv?.info.agents.find((a) => a.kind === p.agent)?.path;
  if (!path) return p.agent;
  return win ? `"${path}"` : `'${path.replace(/'/g, "'\\''")}'`;
}

export const programOf = (j: Job): Program | undefined => PROGRAMS.find((p) => p.label === j.spec.name);

/** The agent behind a job: an agent job's own, or the program a terminal was opened with. */
export function agentOf(j: Job): string | undefined {
  const k = j.spec.kind;
  if (k.type === "agent") return k.agent;
  return programOf(j)?.agent;
}

/** Terminals are named by their program; watched agents by the agent. */
export function terminalTitle(j: Job): string {
  const k = j.spec.kind;
  if (!j.spec.pty && k.type === "agent") return agentName(k.agent);
  return j.spec.name ?? (k.type === "agent" ? agentName(k.agent) : "Terminal");
}

const DONE = ["succeeded", "failed", "cancelled", "timed_out", "memory_exceeded"];
export const isDone = (j: Job) => DONE.includes(j.state);
export const isRunning = (j: Job) => j.state === "running" || j.state === "assigned";

export const SIX_HOURS = 6 * 3600_000;

/** Pty jobs that are waiting, running or finished lately, plus running agents (read-only). Newest first. */
export function terminalJobs(jobs: Job[], now: number): Job[] {
  const terms = jobs.filter((j) => j.spec.pty && (!isDone(j) || now - (j.finished_ms ?? j.created_ms) < SIX_HOURS));
  const watching = jobs.filter((j) => !j.spec.pty && j.spec.kind.type === "agent" && isRunning(j));
  return [...terms, ...watching].sort((a, b) => b.created_ms - a.created_ms);
}

export function stateLabel(s: Job["state"]): string {
  return { queued: "Waiting", assigned: "Starting", running: "Running", orphaned: "Reconnecting", succeeded: "Finished", failed: "Failed", cancelled: "Stopped", timed_out: "Timed out", memory_exceeded: "Out of memory" }[s];
}

/** Why a queued job has not started, in plain words. */
export function waitingWhy(job: Job, dv: DeviceView | undefined): string {
  const r = dv?.resources;
  const reserve = dv?.info.reserve_mb ?? 0;
  if (job.pending_reason) return job.pending_reason;
  if (r?.not_accepting_reason) return r.not_accepting_reason;
  if (dv && r && reserve && r.mem_available_mb - (job.spec.resources?.mem_mb ?? 0) < reserve) {
    return `${dv.info.name} has ${gb(r.mem_available_mb)} free and Mitochondria keeps ${gb(reserve)} free there`;
  }
  if (dv && !dv.online) return `${dv.info.name} is offline`;
  return "Finding a device with room";
}
