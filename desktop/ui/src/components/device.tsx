import { LifeBuoy, Pause, Play, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { devices as devApi } from "../lib/api";
import { ago, deviceStatus, gb, jobTitle, isDone, agentName } from "../lib/format";
import { navigate } from "../lib/router";
import { useStore } from "../lib/store";
import type { CleanItem, Device } from "../lib/types";
import { errorText } from "../lib/transport";
import { useDialogs } from "./dialogs";
import { needsSignIn } from "../lib/signin";
import { AgentIcon } from "./AgentIcon";
import { memJobLines, MemoryBar } from "./MemoryBar";
import { PeekFrame } from "./Peek";
import { Banner, Button, Chip, Dot, Kv, StateIcon, Tabs } from "./ui";

export const DeviceStatusChip = ({ d }: { d: Device }) => {
  const s = deviceStatus(d);
  return <span title={d.resources.not_accepting_reason ?? undefined} className="inline-flex items-center gap-1.5 text-sm"><Dot tone={s.tone} pulse={d.online && d.running_jobs.length > 0} />{s.label}</span>;
};

// ----- a slider that commits when released --------------------------------------------

export function ShareSlider({ label, icon, min, max, step, value, fmt, of, hint, disabled, onCommit }: {
  label: string; icon?: ReactNode; min: number; max: number; step: number; value: number | null; fmt: (v: number) => string; of: string; hint: string; disabled?: boolean; onCommit: (v: number | null) => void;
}) {
  const [v, setV] = useState(value ?? max);
  const drag = useRef(false);
  useEffect(() => { if (!drag.current) setV(value ?? max); }, [value, max]);
  const pct = ((v - min) / Math.max(1, max - min)) * 100;
  const commit = (el: HTMLInputElement) => { drag.current = false; const n = Number(el.value); onCommit(n >= max ? null : n); };
  return (
    <div className="py-2.5 first:pt-0 last:pb-0">
      <div className="mb-2 flex items-center justify-between">
        <span className="flex items-center gap-2 font-medium">{icon && <span className="text-muted">{icon}</span>}{label}</span>
        <span className="tabular-nums">{v >= max ? "No limit" : fmt(v)} <span className="text-xs text-faint">of {of}</span></span>
      </div>
      <input type="range" aria-label={label} className="w-full" min={min} max={max} step={step} value={v} disabled={disabled} style={{ ["--p" as string]: `${pct}%` }}
        onPointerDown={() => { drag.current = true; }}
        onChange={(e) => setV(Number(e.target.value))}
        onPointerUp={(e) => commit(e.currentTarget)}
        onKeyUp={(e) => commit(e.currentTarget)} />
      <p className="mt-1 text-xs text-faint">{hint}</p>
    </div>
  );
}

// ----- storage: what Mitochondria keeps on a device, and clearing it ----------------------------

const CLEAN_NAMES: Record<string, [string, string]> = {
  workspaces: ["Finished job folders", "Files left by jobs that ended."],
  snapshots: ["Change snapshots", "Left over from interrupted jobs."],
  "box-packages": ["Linux box downloads", "Package files apt, npm and pip can download again."],
  "box-tmp": ["Linux box temp files", "The box's /tmp."],
};
export const mbText = (mb: number) => (mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb} MB`);

export function StorageCard({ deviceId, auto }: { deviceId: string; auto?: boolean }) {
  const { fail } = useStore();
  const dlg = useDialogs();
  const [st, setSt] = useState<{ items?: CleanItem[]; busy?: boolean; error?: string; note?: string } | null>(null);

  const scan = async () => {
    setSt((s) => ({ ...s, busy: true }));
    try { const r = await devApi.clean(deviceId, [], true); setSt({ items: r.items }); }
    catch (e) { setSt({ error: errorText(e) }); }
  };
  useEffect(() => {
    setSt(null);
    if (auto) void scan();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deviceId]);

  const clear = (kind: string) => {
    if (!st?.items) return;
    const picked = kind === "all" ? st.items.filter((i) => !i.in_use) : st.items.filter((i) => i.kind === kind);
    const mb = picked.reduce((n, i) => n + i.mb, 0);
    dlg.confirm({
      title: "Clear this cache?", text: `This frees about ${mbText(mb)}. Running jobs and things you installed are not touched.`, ok: "Clear",
      onOk: async () => {
        const keep = st;
        setSt({ ...keep, busy: true, note: undefined });
        try {
          const r = await devApi.clean(deviceId, picked.map((i) => i.kind), false);
          setSt({ items: r.items, note: `Freed ${mbText(r.freed_mb)}${r.skipped?.length ? `. Skipped: ${r.skipped.join("; ")}` : ""}` });
        } catch (e) { setSt({ ...keep, busy: false }); fail(e); }
      },
    });
  };

  const total = st?.items?.filter((i) => !i.in_use).reduce((n, i) => n + i.mb, 0) ?? 0;
  return (
    <div>
      {!st && <><p className="mb-2 text-xs text-muted">What Mitochondria keeps here: finished job folders and caches.</p><Button size="sm" onClick={scan}>Check storage</Button></>}
      {st?.busy && !st.items && <p className="text-muted">Measuring</p>}
      {st?.error && <><p className="mb-2 text-bad">{st.error}</p><Button size="sm" onClick={scan}>Try again</Button></>}
      {st?.items && (
        <>
          <div className="divide-y divide-line">
            {st.items.map((i) => {
              const [name, what] = CLEAN_NAMES[i.kind] ?? [i.kind, ""];
              return (
                <div key={i.kind} className="flex items-center justify-between gap-3 py-2 first:pt-0">
                  <div className="min-w-0"><div className="font-medium">{name} <span className="font-normal text-muted">{mbText(i.mb)}</span></div><div className="text-xs text-muted">{i.in_use ? "A job is using the Linux box right now." : what}</div></div>
                  <Button size="sm" disabled={st.busy || i.in_use || i.mb === 0} onClick={() => clear(i.kind)}>Clear</Button>
                </div>
              );
            })}
          </div>
          <div className="mt-3"><Button size="sm" disabled={st.busy || total === 0} onClick={() => clear("all")}>Clear all caches{total ? ` (${mbText(total)})` : ""}</Button></div>
          {st.note && <p className="mt-2 text-xs text-muted">{st.note}</p>}
          <p className="mt-2 text-xs text-faint">Running jobs and things you installed (like Claude Code in the Linux box) are never touched.</p>
        </>
      )}
    </div>
  );
}

// ----- the device peek ---------------------------------------------------------------

export function DevicePeek({ deviceId, full }: { deviceId: string; full: boolean }) {
  const { device, jobs, app, cluster, myDeviceId, toast, fail, refresh } = useStore();
  const dlg = useDialogs();
  const [tab, setTab] = useState<"overview" | "storage">("overview");
  const d = device(deviceId);
  if (!d) return <PeekFrame title="Loading" id={deviceId} page="devices" full={full} onClose={() => navigate("devices")}><p className="p-4 text-muted">This device is gone or not loaded yet.</p></PeekFrame>;

  const r = d.resources;
  const mine = d.info.device_id === myDeviceId;
  const admin = !!app?.is_admin;
  const running = jobs.filter((j) => j.device_id === deviceId && !isDone(j));
  const max = Math.max(512, r.mem_total_mb);
  const lines = memJobLines(d, jobs);
  const drain = async (v: boolean) => { try { await devApi.drain(deviceId, v); void refresh(); } catch (e) { fail(e); } };
  // The standby: a device with the desktop app, other than the one hosting the network.
  const isStandby = cluster?.standby === deviceId;
  const canStandby = admin && !!d.info.can_standby && !(mine && app?.mode === "host") && !cluster?.serving_as_standby;
  const standby = async (v: boolean) => {
    try {
      await devApi.setStandby(v ? deviceId : null);
      toast(v ? `${d.info.name} is the standby` : "No standby");
      void refresh();
    } catch (e) { fail(e); }
  };

  return (
    <PeekFrame id={deviceId} page="devices" full={full} onClose={() => navigate("devices")}
      title={<span className="flex items-center gap-2"><Dot tone={deviceStatus(d).tone} /><span className="truncate">{d.info.name}</span>{mine && <Chip>This computer</Chip>}{isStandby && <Chip>Standby</Chip>}</span>}
      actions={admin ? <>
        {d.draining ? <Button size="sm" onClick={() => drain(false)}><Play size={12} />Accept work</Button> : <Button size="sm" onClick={() => drain(true)}><Pause size={12} />Stop new work</Button>}
        {(canStandby || isStandby) && (isStandby
          ? <Button size="sm" onClick={() => standby(false)}><LifeBuoy size={12} />Not the standby</Button>
          : <Button size="sm" onClick={() => standby(true)}><LifeBuoy size={12} />Make standby</Button>)}
        {!d.online && <Button size="sm" variant="danger" onClick={() => dlg.confirm({ title: `Forget ${d.info.name}?`, text: "It disappears from the list. If it comes back online with its token it reappears.", ok: "Forget", onOk: async () => { await devApi.forget(deviceId); navigate("devices"); void refresh(); } })}><Trash2 size={12} />Forget</Button>}
      </> : undefined}>
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "overview", label: "Overview" }, ...(admin && d.online ? [{ id: "storage" as const, label: "Storage" }] : [])]} />
      <div className="min-h-0 flex-1 space-y-5 overflow-auto p-4">
        {tab === "overview" ? (
          <>
            <Kv rows={[
              ["Status", <DeviceStatusChip d={d} />],
              ["Hostname", d.info.hostname],
              ["System", `${d.info.platform}, ${d.info.os_version}, ${d.info.arch}`],
              ["CPU", `${r.cpu_cores} cores, ${Math.round(r.cpu_usage)}% busy`],
              ["Memory", `${gb(r.mem_available_mb)} free of ${gb(r.mem_total_mb)}, ${gb(d.schedulable_mb)} for jobs`],
              ["Disk", `${gb(r.disk_available_mb)} free of ${gb(r.disk_total_mb)}`],
              ["Battery", r.battery ? `${Math.round(r.battery.percent)}%${r.battery.charging ? ", charging" : ""}` : null],
              ["Not sharing", r.not_accepting_reason],
              ["Toolchains", d.info.toolchains?.length ? <span className="flex flex-wrap gap-1.5">{d.info.toolchains.map((t) => <Chip key={t.name}>{t.name}<span className="font-mono text-faint">{t.version}</span></Chip>)}</span> : "-"],
              ["Agents", d.info.agents.length ? <span className="flex flex-wrap gap-1.5">{d.info.agents.map((a) => needsSignIn(d, a.kind)
                ? <button key={a.kind} type="button" className="signin-chip" onClick={() => dlg.signIn(d.info.device_id, a.kind)} title={`${agentName(a.kind)} isn't signed in here`}><AgentIcon agent={a.kind} size={12} />{agentName(a.kind)} · Sign in</button>
                : <Chip key={a.kind}><AgentIcon agent={a.kind} size={12} />{agentName(a.kind)}</Chip>)}</span> : "-"],
              ["Standby", isStandby ? (cluster?.fallbacks?.length ? `Takes over at ${cluster.fallbacks[0]} if the main machine goes away` : "Chosen; it hasn't pulled a copy yet") : null],
              ["Last seen", d.online ? "now" : ago(d.last_seen_ms)],
            ]} />
            {d.online && (
              <div>
                <h4 className="mb-2 text-xs font-medium text-faint">Where memory goes</h4>
                <MemoryBar device={d} jobs={jobs} />
                {lines.length > 0 && <div className="mt-3 space-y-1 text-sm">{lines.map((l) => <div key={l.id} className="flex justify-between gap-3"><b className="font-medium">{l.label}</b><span className="text-faint">{l.line}</span></div>)}</div>}
              </div>
            )}
            {admin && d.online && !mine && (d.info.remote_share === false
              ? <p className="text-sm text-muted">This device doesn't allow changes from other devices.</p>
              : <ShareSlider label="Memory for Mitochondria" min={512} max={max} step={256} value={r.share?.mem_mb ?? null} fmt={gb} of={gb(max)} hint="Running work is never stopped by lowering this. New work waits."
                  onCommit={(v) => devApi.setShare(deviceId, { ...(r.share ?? {}), mem_mb: v }).then(() => { toast("Memory limit sent"); void refresh(); }).catch(fail)} />)}
            <div>
              <h4 className="mb-2 text-xs font-medium text-faint">Running here</h4>
              {running.length ? <ul className="overflow-hidden rounded-md border border-line">{running.map((j) => (
                <li key={j.id}><button type="button" onClick={() => navigate("jobs", j.id)} className="flex h-9 w-full items-center gap-2 border-b border-line px-3 text-left last:border-0 hover:bg-hover"><StateIcon state={j.state} /><span className="truncate">{jobTitle(j)}</span></button></li>
              ))}</ul> : <p className="text-sm text-muted">Nothing right now.</p>}
            </div>
          </>
        ) : <StorageCard deviceId={deviceId} auto />}
        {!d.online && <Banner>This device is offline. Its settings come back when it reconnects.</Banner>}
      </div>
    </PeekFrame>
  );
}
