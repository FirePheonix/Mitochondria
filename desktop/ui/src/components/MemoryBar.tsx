import "@shared/memory-bar.js";
import { useEffect, useRef } from "react";
import type { Device, Job } from "../lib/types";
import { isDone } from "../lib/format";

// shared/memory-bar.js draws the bar and legend; this only hands it an element.
export function MemoryBar({ device, jobs, withNote = true }: { device: Device; jobs: Job[]; withNote?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const mine = jobs.filter((j) => j.device_id === device.info.device_id && !isDone(j));
  const key = JSON.stringify([device.resources, device.online, mine.map((j) => [j.id, j.mem_now_mb, j.spec.resources])]);
  useEffect(() => {
    const el = ref.current;
    const mb = globalThis.WeftMemoryBar;
    if (!el || !mb) return;
    if (!device.online) { el.textContent = ""; return; }
    mb.renderMemoryBar(el, mb.segments(device, mine), withNote ? { device } : undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, withNote]);
  return <div ref={ref} />;
}

export function memJobLines(device: Device, jobs: Job[]) {
  const mb = globalThis.WeftMemoryBar;
  if (!mb) return [];
  return jobs
    .filter((j) => j.device_id === device.info.device_id && !isDone(j) && j.mem_now_mb != null)
    .map((j) => ({ id: j.id, label: mb.jobLabel(j), line: mb.jobLine(j) }));
}
