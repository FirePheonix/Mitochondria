type MemoryView = { online: boolean; resources: { mem_total_mb: number; mem_available_mb: number } };

/** How full the network's memory is, 0..1: used over total across online devices. */
export function networkPressure(devices: readonly MemoryView[]): number {
  let total = 0;
  let used = 0;
  for (const d of devices) {
    if (!d.online || !(d.resources.mem_total_mb > 0)) continue;
    total += d.resources.mem_total_mb;
    used += d.resources.mem_total_mb - d.resources.mem_available_mb;
  }
  return total > 0 ? Math.min(1, Math.max(0, used / total)) : 0;
}
