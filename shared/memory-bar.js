// Where a device's memory goes, as a list of segments and a stacked bar.
// Plain JS with no dependencies: the desktop app and the web dashboard load it
// with a <script> tag (it sets `MitoMemoryBar`), and `node --test` requires it.
//
// segments(device, jobs) -> [{ label, mb, kind, over, ... }] where kind is
//   "other"   everything on the device that is not Mitochondria
//   "mito"    the Mitochondria worker itself
//   "job"     one running job
//   "free"    memory Mitochondria may still use
//   "reserve" kept for the device (its own reserve, and anything the owner
//             did not share)
// The `mb` values add up to the device's total memory. Every segment has
// `over: true` when Mitochondria's jobs together use more than the owner shares; the
// array itself carries the same flag as `.over`.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.MitoMemoryBar = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const num = (v) => (Number.isFinite(v) && v > 0 ? v : 0);
  // mito_proto::SHARE_FLOOR_MB: free memory left alone once the owner picks a share.
  const SHARE_FLOOR_MB = 768;

  function fmt(mb) {
    mb = Math.round(num(mb));
    return mb >= 1024 ? `${(mb / 1024).toFixed(mb >= 10240 ? 0 : 1)} GB` : `${mb} MB`;
  }

  function jobLabel(job) {
    const spec = job.spec || {};
    const kind = spec.kind || {};
    return spec.name || (kind.type === "agent" ? kind.agent : "") || (kind.type === "shell" ? "shell" : "") || kind.program || "job";
  }

  // What the device calls the memory it keeps for itself.
  function keptLabel(device) {
    const p = device && device.info && device.info.platform;
    return p === "android" ? "kept for phone" : "kept for this device";
  }

  function segments(device, jobs) {
    const r = (device && device.resources) || {};
    const total = num(r.mem_total_mb);
    const reserve = num(device && device.info && device.info.reserve_mb);
    const share = r.share && Number.isFinite(r.share.mem_mb) ? r.share.mem_mb : null;
    // As the scheduler: once the owner picks an amount, only a small floor stays back.
    const keep = share == null ? reserve : Math.min(reserve, SHARE_FLOOR_MB);
    const usable = Math.max(0, Math.min(total - keep, share == null ? Infinity : share));

    const running = (jobs || []).filter((j) => Number.isFinite(j.mem_now_mb));
    const jobSegs = running.map((j) => ({
      label: jobLabel(j),
      mb: num(j.mem_now_mb),
      kind: "job",
      job_id: j.id,
      peak_mb: Number.isFinite(j.peak_mem_mb) ? j.peak_mem_mb : null,
      limit_mb: j.spec && j.spec.limits && Number.isFinite(j.spec.limits.max_mem_mb) ? j.spec.limits.max_mem_mb : null,
      reserved_mb: j.spec && j.spec.resources ? num(j.spec.resources.mem_mb) : 0,
    }));
    const mitoMb = Math.min(num(r.mito_mem_mb), total);
    const jobsMb = jobSegs.reduce((a, s) => a + s.mb, 0);
    const used = mitoMb + jobsMb;

    // Others take what is neither free nor Mitochondria's. If the numbers disagree
    // (they come from different moments), trim so the bar never overflows.
    let other = Math.max(0, total - num(r.mem_available_mb) - used);
    other = Math.min(other, Math.max(0, total - used));
    const remaining = Math.max(0, total - used - other);
    const free = Math.max(0, Math.min(usable - used, remaining - keep));
    const kept = Math.max(0, remaining - free);
    const over = share != null && used > share;

    const out = [{ label: "Other apps", mb: other, kind: "other" }, { label: "Mitochondria", mb: mitoMb, kind: "mito" }, ...jobSegs]
      .concat([{ label: "free for Mitochondria", mb: free, kind: "free" }, { label: keptLabel(device), mb: kept, kind: "reserve" }]);
    // Jobs above the total (clock skew between reports) are scaled down so the sum stays the total.
    const sum = out.reduce((a, s) => a + s.mb, 0);
    if (sum > total && sum > 0) for (const s of out) s.mb = (s.mb * total) / sum;
    for (const s of out) s.over = over;
    out.over = over;
    out.total_mb = total;
    return out;
  }

  // "312 MB now · peak 401 MB · limit 600 MB"
  function jobLine(job) {
    const parts = [];
    if (Number.isFinite(job.mem_now_mb)) parts.push(`${fmt(job.mem_now_mb)} now`);
    if (Number.isFinite(job.peak_mem_mb)) parts.push(`peak ${fmt(job.peak_mem_mb)}`);
    const lim = job.spec && job.spec.limits && job.spec.limits.max_mem_mb;
    if (Number.isFinite(lim)) parts.push(`limit ${fmt(lim)}`);
    else if (job.spec && job.spec.resources && job.spec.resources.mem_mb) parts.push(`reserved ${fmt(job.spec.resources.mem_mb)}`);
    return parts.join(" · ");
  }

  // One plain sentence under the bar.
  function summary(device, segs) {
    const by = (k) => segs.filter((s) => s.kind === k).reduce((a, s) => a + s.mb, 0);
    const share = device && device.resources && device.resources.share && device.resources.share.mem_mb;
    if (segs.over) return `Mitochondria is using ${fmt(by("mito") + by("job"))}, over the ${fmt(share)} limit. Running work carries on; new work waits.`;
    const info = (device && device.info) || {};
    const where = info.platform === "android" ? "the phone" : "this computer";
    const free = by("free");
    if (share != null) {
      if (free + by("mito") + by("job") >= share - 1) return `Mitochondria can use all ${fmt(share)} you chose. It always leaves ${fmt(Math.min(num(info.reserve_mb), SHARE_FLOOR_MB))} free for ${where}.`;
      return `Mitochondria can use ${fmt(free)} right now, less than the ${fmt(share)} you chose: ${where} has only ${fmt(device.resources.mem_available_mb)} free. Closing apps frees more.`;
    }
    return `Mitochondria can use ${fmt(free)} right now. It keeps ${fmt(info.reserve_mb)} back for ${where}; pick an amount to choose yourself.`;
  }

  // Draw the bar and a legend into `el` (any element); safe to call again.
  function renderMemoryBar(el, segs, opts) {
    const doc = el.ownerDocument;
    const total = segs.reduce((a, s) => a + s.mb, 0) || 1;
    const h = (tag, cls, text) => {
      const n = doc.createElement(tag);
      if (cls) n.className = cls;
      if (text != null) n.textContent = text;
      return n;
    };
    const wrap = h("div", `mbar${segs.over ? " over" : ""}`);
    const bar = h("div", "mbar-track");
    segs.forEach((s) => {
      if (s.mb <= 0) return;
      const seg = h("i", `mbar-seg mbar-${s.kind}`);
      seg.style.width = `${(s.mb / total) * 100}%`;
      seg.title = `${s.label}: ${fmt(s.mb)}`;
      bar.appendChild(seg);
    });
    wrap.appendChild(bar);
    const legend = h("div", "mbar-legend");
    segs.forEach((s) => {
      if (s.mb <= 0 && s.kind !== "free") return;
      const item = h("span", "mbar-key");
      item.appendChild(h("i", `mbar-dot mbar-${s.kind}`));
      item.appendChild(doc.createTextNode(`${s.label} ${fmt(s.mb)}`));
      legend.appendChild(item);
    });
    wrap.appendChild(legend);
    if (opts && opts.device) wrap.appendChild(h("div", "mbar-note", summary(opts.device, segs)));
    el.replaceChildren(wrap);
  }

  return { segments, renderMemoryBar, jobLine, jobLabel, summary, fmt };
});
