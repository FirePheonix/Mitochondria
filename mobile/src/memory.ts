// Where a device's memory goes. The same rules as shared/memory-bar.js (used by
// the desktop app and the web dashboard), which Metro can't import from outside
// this folder. Keep the two in step; shared/memory-bar.test.mjs covers the rules.
import type { DeviceView, Job } from "./types";

export type SegKind = "other" | "mito" | "job" | "free" | "reserve";
export interface Seg { label: string; mb: number; kind: SegKind; over: boolean }
export interface Segs { items: Seg[]; over: boolean }

/** mito_proto::SHARE_FLOOR_MB: free memory left alone once the owner picks a share. */
export const SHARE_FLOOR_MB = 768;

/** Memory kept back for the device: its reserve, or just the floor once the owner picks a share. */
export function keptMb(reserve: number, share: number | null): number {
  return share === null ? reserve : Math.min(reserve, SHARE_FLOOR_MB);
}

const num = (v: number | null | undefined) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);

export function jobLabel(j: Job): string {
  const k = j.spec.kind;
  return j.spec.name || (k.type === "agent" ? k.agent : k.type === "shell" ? "shell" : k.program) || "job";
}

export function segments(d: DeviceView, jobs: Job[]): Segs {
  const r = d.resources;
  const total = num(r.mem_total_mb);
  const reserve = num(d.info.reserve_mb);
  const share = typeof r.share?.mem_mb === "number" ? r.share.mem_mb : null;
  const keep = keptMb(reserve, share);
  const usable = Math.max(0, Math.min(total - keep, share ?? Infinity));
  const running = jobs.filter((j) => typeof j.mem_now_mb === "number");
  const jobItems: Seg[] = running.map((j) => ({ label: jobLabel(j), mb: num(j.mem_now_mb), kind: "job", over: false }));
  const mito = Math.min(num(r.mito_mem_mb), total);
  const used = mito + jobItems.reduce((a, s) => a + s.mb, 0);
  const other = Math.min(Math.max(0, total - num(r.mem_available_mb) - used), Math.max(0, total - used));
  const remaining = Math.max(0, total - used - other);
  const free = Math.max(0, Math.min(usable - used, remaining - keep));
  const kept = Math.max(0, remaining - free);
  const over = share !== null && used > share;
  const items: Seg[] = [
    { label: "Other apps", mb: other, kind: "other", over },
    { label: "Mitochondria", mb: mito, kind: "mito", over },
    ...jobItems,
    { label: "free for Mitochondria", mb: free, kind: "free", over },
    { label: d.info.platform === "android" ? "kept for phone" : "kept for this device", mb: kept, kind: "reserve", over },
  ];
  const sum = items.reduce((a, s) => a + s.mb, 0);
  if (sum > total && sum > 0) for (const s of items) s.mb = (s.mb * total) / sum;
  for (const s of items) s.over = over;
  return { items, over };
}

const fmt = (mb: number) => (mb >= 1024 ? `${(mb / 1024).toFixed(mb >= 10240 ? 0 : 1)} GB` : `${Math.round(mb)} MB`);

/** "312 MB now · peak 401 MB · limit 600 MB" */
export function jobLine(j: Job): string {
  const parts: string[] = [];
  if (typeof j.mem_now_mb === "number") parts.push(`${fmt(j.mem_now_mb)} now`);
  if (typeof j.peak_mem_mb === "number") parts.push(`peak ${fmt(j.peak_mem_mb)}`);
  const lim = j.spec.limits?.max_mem_mb;
  if (typeof lim === "number") parts.push(`limit ${fmt(lim)}`);
  else if (j.spec.resources.mem_mb) parts.push(`reserved ${fmt(j.spec.resources.mem_mb)}`);
  return parts.join(" · ");
}

/** One plain sentence under the bar. */
export function summary(d: DeviceView, segs: Segs): string {
  const by = (k: SegKind) => segs.items.filter((s) => s.kind === k).reduce((a, s) => a + s.mb, 0);
  const share = d.resources.share?.mem_mb;
  if (segs.over) return `Mitochondria is using ${fmt(by("mito") + by("job"))}, over the ${fmt(share ?? 0)} limit. Running work carries on; new work waits.`;
  const where = d.info.platform === "android" ? "the phone" : "this computer";
  const free = by("free");
  if (typeof share === "number") {
    if (free + by("mito") + by("job") >= share - 1) return `Mitochondria can use all ${fmt(share)} you chose. It always leaves ${fmt(keptMb(num(d.info.reserve_mb), share))} free for ${where}.`;
    return `Mitochondria can use ${fmt(free)} right now, less than the ${fmt(share)} you chose: ${where} has only ${fmt(d.resources.mem_available_mb)} free. Closing apps frees more.`;
  }
  return `Mitochondria can use ${fmt(free)} right now. It keeps ${fmt(num(d.info.reserve_mb))} back for ${where}; pick an amount to choose yourself.`;
}
