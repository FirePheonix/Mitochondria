// Sample devices and jobs for previewing the app without a network
// (EXPO_PUBLIC_MOCK=1, development only). It answers the same calls the real
// Api does. build-box has Claude Code but hasn't signed it in, so the app
// offers to; its sign-in terminal prints a link and, once a code is typed,
// the device reports it's in.
import { Api, type Session } from "./api";
import type { DeviceView, Job, JobSpec, JobState, LogChunk, MitoEvent } from "./types";

export const MOCK = process.env.EXPO_PUBLIC_MOCK === "1";
export const MOCK_SESSION: Session = { url: "http://192.168.1.20:7070", token: "mock", role: "admin" };

const now = Date.now();
const min = 60_000;

const dev = (id: string, name: string, platform: DeviceView["info"]["platform"], os: string, o: { cores?: number; total?: number; free?: number; cpu?: number; online?: boolean; agents?: string[]; running?: string[]; battery?: { percent: number; charging: boolean }; signedOut?: string[] } = {}): DeviceView => ({
  info: {
    device_id: id, name, platform, os_version: os, arch: platform === "android" ? "aarch64" : "x86_64", hostname: name, backends: ["native"],
    agents: (o.agents ?? []).map((k) => ({ kind: k, path: `/usr/bin/${k}` })), tags: [], max_concurrent_jobs: 4, reserve_mb: 2048, worker_version: "0.1.5",
  },
  resources: {
    cpu_cores: o.cores ?? 8, cpu_usage: o.cpu ?? 18, mem_total_mb: o.total ?? 16384, mem_available_mb: o.free ?? 9000,
    disk_total_mb: 512_000, disk_available_mb: 240_000, battery: o.battery, accepting: true, mito_mem_mb: 90, signed_out: o.signedOut,
  },
  online: o.online ?? true, draining: false, last_seen_ms: o.online === false ? now - 3 * 3_600_000 : now,
  running_jobs: o.running ?? [], reserved_mb: (o.running?.length ?? 0) * 1024, schedulable_mb: Math.max(0, (o.free ?? 9000) - 2048),
});

const devices = new Map<string, DeviceView>(
  [
    dev("dev-laptop", "nucleus-laptop", "windows", "Windows 11", { cores: 12, total: 32768, free: 17400, cpu: 34, agents: ["claude", "codex", "opencode"], running: ["j-refactor"] }),
    dev("dev-mbp", "macbook", "macos", "macOS 15.2", { cores: 10, total: 16384, free: 6100, cpu: 52, battery: { percent: 64, charging: false }, agents: ["claude", "gemini"], running: ["j-docs"] }),
    dev("dev-linux", "build-box", "linux", "Ubuntu 24.04", { cores: 16, total: 65536, free: 52000, cpu: 6, agents: ["claude", "codex"], signedOut: ["claude"] }),
    dev("dev-pixel", "pixel-8", "android", "Android 15", { total: 8192, free: 2100, online: false }),
  ].map((d) => [d.info.device_id, d]),
);

const spec = (kind: JobSpec["kind"], o: Partial<JobSpec> = {}): Job["spec"] => ({ kind, resources: { mem_mb: 1024, cpu: 1 }, ...o } as Job["spec"]);
const agent = (a: string, prompt: string) => ({ type: "agent" as const, agent: a, prompt, args: [] });
const job = (id: string, s: Job["spec"], state: JobState, device: string | undefined, ago: number, o: Partial<Job> = {}): Job => ({
  id, spec: s, state, device_id: device, attempt: 1, created_ms: now - ago * min,
  started_ms: state === "queued" ? undefined : now - (ago - 0.3) * min,
  finished_ms: ["succeeded", "failed", "cancelled"].includes(state) ? now - (ago - 4) * min : undefined, ...o,
});

const jobs = new Map<string, Job>(
  [
    job("j-refactor", spec(agent("claude", "Refactor the scheduler so placement and retries live in separate modules")), "running", "dev-laptop", 9, { mem_now_mb: 1240, activity: { now: "Editing crates/mito-coordinator/src/place.rs", turns: 14, tokens: 52000, done: false, at_ms: now } }),
    job("j-docs", spec(agent("gemini", "Write the setup guide for Android")), "running", "dev-mbp", 14, { mem_now_mb: 700, activity: { now: "Reading docs/android.md", turns: 6, tokens: 18000, done: false, at_ms: now } }),
    job("t-shell", spec({ type: "shell", script: "bash -l" }, { name: "Shell", pty: { cols: 80, rows: 30 } }), "running", "dev-linux", 4, { mem_now_mb: 48 }),
    job("j-queue", spec({ type: "shell", script: "npm run e2e" }), "queued", undefined, 1, { pending_reason: "waiting for 2 GB of memory" }),
    job("j-auth", spec(agent("claude", "Fix the flaky pairing code test and explain what was wrong")), "succeeded", "dev-linux", 55, { exit_code: 0, changes: { files: 2, insertions: 31, deletions: 9 } }),
    job("j-tests", spec({ type: "shell", script: "cargo test --workspace" }), "succeeded", "dev-linux", 150, { exit_code: 0 }),
    job("j-lint", spec({ type: "shell", script: "cargo clippy --workspace -- -D warnings" }), "failed", "dev-mbp", 80, { exit_code: 101, error: "clippy found 3 warnings" }),
  ].map((j) => [j.id, j]),
);

const logs = new Map<string, LogChunk[]>();
const say = (id: string, data: string) => {
  const list = logs.get(id) ?? [];
  list.push({ seq: list.length, stream: "stdout", data, ts_ms: Date.now() });
  logs.set(id, list);
};
let next = 1;

export class MockApi extends Api {
  constructor() { super(MOCK_SESSION); }
  devices = async () => [...devices.values()];
  jobs = async () => [...jobs.values()].sort((a, b) => b.created_ms - a.created_ms);
  job = async (id: string) => jobs.get(id)!;
  logs = async (id: string, after?: number) => (logs.get(id) ?? []).filter((c) => after == null || c.seq > after);
  submit = async (s: JobSpec) => {
    const id = `m-${next++}`;
    const j = job(id, { ...s, resources: { mem_mb: s.resources?.mem_mb ?? 512, cpu: s.resources?.cpu ?? 1 } } as Job["spec"], "running", s.placement?.device ?? "dev-linux", 0);
    jobs.set(id, j);
    if (s.private) {
      say(id, "Welcome to Claude Code\r\n\r\nSelect login method: 1. Claude account\r\n");
      setTimeout(() => say(id, "Browser didn't open? Use the url below to sign in:\r\n\r\nhttps://claude.ai/oauth/authorize?code=true&client_id=mock&state=preview\r\n\r\nPaste code here if prompted > "), 1500);
    }
    return j;
  };
  input = async (id: string, data: string) => {
    say(id, data);
    if (/\r|\n/.test(data) && jobs.get(id)?.spec.private) {
      say(id, "\r\nLogin successful.\r\n");
      const d = [...devices.values()].find((x) => x.info.device_id === jobs.get(id)?.device_id);
      if (d) devices.set(d.info.device_id, { ...d, resources: { ...d.resources, signed_out: [] } });
      listeners.forEach((fn) => d && fn({ type: "device", device: devices.get(d.info.device_id)! }));
    }
    return { ok: true };
  };
  cancel = async (id: string) => {
    const j = { ...jobs.get(id)!, state: "cancelled" as const, finished_ms: Date.now() };
    jobs.set(id, j);
    return j;
  };
  drain = async (id: string, drain: boolean) => {
    const d = { ...devices.get(id)!, draining: drain };
    devices.set(id, d);
    return d;
  };
  resize = async () => ({ ok: true });
  pairCode = async () => ({ code: "482913", expires_ms: Date.now() + 300_000 });
  events(onEvent: (e: MitoEvent) => void, onStatus: (live: boolean) => void) {
    listeners.add(onEvent);
    setTimeout(() => onStatus(true), 0);
    return { close: () => { listeners.delete(onEvent); } };
  }
}

const listeners = new Set<(e: MitoEvent) => void>();
