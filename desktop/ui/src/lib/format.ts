import type { Device, Job, JobState } from "./types";

export const gb = (v: number | null | undefined) => {
  const mb = Number(v) || 0;
  return mb >= 1024 ? `${(mb / 1024).toFixed(mb >= 10240 ? 0 : 1)} GB` : `${Math.round(mb)} MB`;
};

export function dur(ms: number | null | undefined) {
  if (ms == null || ms < 0) return "-";
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

export function ago(ms: number | null | undefined) {
  if (!ms) return "-";
  const d = Date.now() - ms;
  if (d < 60_000) return "just now";
  if (d < 3_600_000) return `${Math.floor(d / 60_000)}m ago`;
  if (d < 86_400_000) return `${Math.floor(d / 3_600_000)}h ago`;
  return new Date(ms).toLocaleDateString([], { month: "short", day: "numeric" });
}

export const time = (ms: number | null | undefined) =>
  ms ? new Date(ms).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit" }) : "-";

export const shortId = (id: string) => (id.length > 8 ? id.slice(0, 8) : id);

export const TERMINAL = new Set<JobState>(["succeeded", "failed", "cancelled", "timed_out", "memory_exceeded"]);
export const isDone = (j: { state: JobState }) => TERMINAL.has(j.state);
export const isRunning = (j: { state: JobState }) => j.state === "running" || j.state === "assigned";

export type Column = "queued" | "running" | "finished" | "failed";

export const STATE_INFO: Record<JobState, { label: string; col: Column }> = {
  queued: { label: "Queued", col: "queued" },
  assigned: { label: "Starting", col: "running" },
  running: { label: "Running", col: "running" },
  orphaned: { label: "Device lost", col: "running" },
  paused: { label: "Paused", col: "running" },
  succeeded: { label: "Done", col: "finished" },
  failed: { label: "Failed", col: "failed" },
  cancelled: { label: "Cancelled", col: "failed" },
  timed_out: { label: "Timed out", col: "failed" },
  memory_exceeded: { label: "Out of memory", col: "failed" },
};

export const COLUMNS: { id: Column; label: string; empty: string }[] = [
  { id: "queued", label: "Queued", empty: "Work waits here until a device has room." },
  { id: "running", label: "Running", empty: "Nothing is running right now." },
  { id: "finished", label: "Finished", empty: "Finished work lands here." },
  { id: "failed", label: "Failed", empty: "Nothing has failed." },
];

export const stateLabel = (s: string) => STATE_INFO[s as JobState]?.label ?? s;
export const stateCol = (s: string): Column => STATE_INFO[s as JobState]?.col ?? "queued";

export const jobTitle = (j: Job): string => {
  const k = j.spec.kind;
  if (k.type === "agent") return k.prompt;
  if (j.spec.name) return j.spec.name;
  if (k.type === "shell") return k.script;
  return [k.program, ...(k.args ?? [])].join(" ");
};

export const jobWhat = (j: Job): string => {
  const k = j.spec.kind;
  if (k.type === "agent") return k.prompt;
  if (k.type === "shell") return k.script;
  return [k.program, ...(k.args ?? [])].join(" ");
};

export const jobAgent = (j: Job): string | null => (j.spec.kind.type === "agent" ? j.spec.kind.agent : null);
export const jobKindLabel = (j: Job) => (j.spec.kind.type === "agent" ? j.spec.kind.agent : j.spec.kind.type === "shell" ? "Shell" : "Command");

export function jobNote(j: Job): string {
  const run = j.started_ms ? dur((j.finished_ms || Date.now()) - j.started_ms) : null;
  switch (stateCol(j.state)) {
    case "queued":
      return j.pending_reason ? `Waiting: ${j.pending_reason}` : "Waiting for a device";
    case "running":
      return j.state === "orphaned" ? "Device dropped off, waiting for it" : j.state === "paused" ? "Paused, memory kept" : `Running for ${run || "0s"}`;
    case "finished":
      return `Finished in ${run || "0s"}`;
    default:
      return j.error || (j.exit_code != null ? `Exit code ${j.exit_code}` : stateLabel(j.state));
  }
}

export type DeviceStatus = { label: string; tone: "green" | "gray" | "violet" | "orange" };
export function deviceStatus(d: Device): DeviceStatus {
  if (!d.online) return { label: "Offline", tone: "gray" };
  if (d.draining) return { label: "Draining", tone: "violet" };
  if (!d.resources.accepting) return { label: "Not sharing", tone: "orange" };
  return { label: "Online", tone: "green" };
}

export const AGENT_KINDS = ["claude", "codex", "opencode", "gemini", "aider"] as const;
export const AGENT_NAMES: Record<string, string> = {
  claude: "Claude Code",
  codex: "Codex",
  opencode: "OpenCode",
  gemini: "Gemini",
  aider: "Aider",
};
export const agentName = (k: string) => AGENT_NAMES[k] ?? k;

export const greeting = () => {
  const h = new Date().getHours();
  return h < 5 ? "Working late" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
};

export const stripScheme = (u?: string | null) => (u ?? "").replace(/^https?:\/\//, "");
