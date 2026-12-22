import { mountTerminal } from "@shared/terminal.js";
import { Eye, LayoutGrid, Maximize2, Plus, RotateCw, Rows3, Square, SquareTerminal, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { call, jobs as jobApi } from "../lib/api";
import { agentName, ago, gb, isDone, isRunning, jobAgent, jobTitle, stateLabel } from "../lib/format";
import { navigate, type Route } from "../lib/router";
import { useStore } from "../lib/store";
import type { Device, Job } from "../lib/types";
import { AgentIcon } from "../components/AgentIcon";
import { useDialogs } from "../components/dialogs";
import { PageHeader } from "../components/layout";
import { PlatformIcon } from "../components/PlatformIcon";
import { TerminalView, TranscriptView, useThreadLog } from "../components/Transcript";
import { Button, Field, IconButton, Input, Modal, Segmented, Select } from "../components/ui";

// ----- what can be opened ------------------------------------------------------------

interface Program { id: string; label: string; agent?: string }
const PROGRAMS: Program[] = [
  { id: "claude", label: "Claude Code", agent: "claude" },
  { id: "codex", label: "Codex", agent: "codex" },
  { id: "gemini", label: "Gemini CLI", agent: "gemini" },
  { id: "opencode", label: "OpenCode", agent: "opencode" },
  { id: "shell", label: "Shell" },
];

/** The command a terminal job runs. Agents start from the path the device reported, when it reported one. */
export function scriptFor(p: { agent?: string }, dv: Device | undefined): string {
  const win = dv?.info.platform === "windows";
  if (!p.agent) return win ? "powershell -NoLogo" : "command -v bash >/dev/null 2>&1 && exec bash -l || exec sh -l";
  const path = dv?.info.agents.find((a) => a.kind === p.agent)?.path;
  if (!path) return p.agent;
  return win ? `"${path}"` : `'${path.replace(/'/g, "'\\''")}'`;
}

const programOf = (j: Job): Program | undefined => PROGRAMS.find((p) => p.label === j.spec.name);
/** Terminals are named by their program; watched agents by the agent. */
const titleOf = (j: Job): string => {
  const agent = jobAgent(j);
  if (!j.spec.pty && agent) return agentName(agent);
  return j.spec.name ?? (agent ? agentName(agent) : "Terminal");
};

// Terminals are dark in both themes, like every terminal app.
export const THEME = {
  background: "#0b0b0c", foreground: "#dedcd5", cursor: "#f4f4f0", cursorAccent: "#0b0b0c", selectionBackground: "rgba(255,255,245,0.2)",
  black: "#1c1c1e", red: "#ef6a5e", green: "#4cc38a", yellow: "#e0ae42", blue: "#6ea2f0", magenta: "#c08af0", cyan: "#5cc8d0", white: "#d6d5d0",
  brightBlack: "#6a6964", brightRed: "#ff8a7e", brightGreen: "#6fdca4", brightYellow: "#f2c864", brightBlue: "#8fb8ff", brightMagenta: "#d4a6ff", brightCyan: "#7fe0e6", brightWhite: "#f4f4f0",
};

// ----- launcher -------------------------------------------------------------------------

function Launcher({ onDone, footer }: { onDone?: () => void; footer?: (start: ReactNode) => ReactNode }) {
  const { devices, myDeviceId, refresh, fail } = useStore();
  const online = devices.filter((d) => d.online);
  const [prog, setProg] = useState("claude");
  const [device, setDevice] = useState(() => (myDeviceId && online.some((d) => d.info.device_id === myDeviceId) ? myDeviceId : online[0]?.info.device_id ?? ""));
  const [path, setPath] = useState("");
  const [busy, setBusy] = useState(false);
  const dv = devices.find((d) => d.info.device_id === device);
  const p = PROGRAMS.find((x) => x.id === prog)!;
  const count = (q: Program) => (q.agent ? online.filter((d) => d.info.agents.some((a) => a.kind === q.agent)).length : online.length);
  const missing = p.agent && dv && !dv.info.agents.some((a) => a.kind === p.agent);

  const start = async () => {
    setBusy(true);
    try {
      const job = await jobApi.openTerminal({ name: p.label, script: scriptFor(p, dv), device: device || undefined, path: path.trim() || undefined, mem_mb: p.agent ? 1024 : 256, cols: 120, rows: 32 });
      await refresh();
      onDone?.();
      navigate("terminals", job.id);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const startBtn = <Button variant="primary" disabled={busy || online.length === 0} onClick={start}><SquareTerminal size={14} />{busy ? "Opening" : "Open terminal"}</Button>;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-5 gap-2" role="radiogroup" aria-label="Program">
        {PROGRAMS.map((q) => {
          const n = count(q);
          return (
            <button key={q.id} type="button" role="radio" aria-checked={prog === q.id} onClick={() => setProg(q.id)}
              className={`g-tile flex flex-col items-start gap-2 rounded-lg border p-3 text-left ${prog === q.id ? "border-ink" : "border-line"}`}>
              {q.agent ? <AgentIcon agent={q.agent} size={20} /> : <SquareTerminal size={20} className="text-muted" />}
              <span className="text-sm font-medium leading-tight">{q.label}</span>
              <span className="text-[11px] text-faint">{q.agent ? (n ? `on ${n} device${n === 1 ? "" : "s"}` : "not found") : "any device"}</span>
            </button>
          );
        })}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Device">
          <Select value={device} onChange={(e) => setDevice(e.target.value)}>
            {online.length === 0 && <option value="">No device is online</option>}
            {online.map((d) => <option key={d.info.device_id} value={d.info.device_id}>{d.info.name}{d.info.device_id === myDeviceId ? " (this computer)" : ""}</option>)}
          </Select>
        </Field>
        <Field label="Folder" hint="Leave empty for a fresh, empty folder.">
          <Input value={path} onChange={(e) => setPath(e.target.value)} placeholder={dv?.info.platform === "windows" ? "D:\\projects\\app" : "~/projects/app"} spellCheck={false} />
        </Field>
      </div>
      {missing && <p className="text-xs text-warn">{agentName(p.agent!)} was not found on {dv!.info.name}. Mitochondria will try "{p.agent}" from its PATH.</p>}
      {footer ? footer(startBtn) : <div className="flex justify-end">{startBtn}</div>}
    </div>
  );
}

// ----- one terminal window ---------------------------------------------------------------

function XTerm({ id, focus }: { id: string; focus: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    return mountTerminal(el, { jobId: id, theme: THEME, fontSize: 13, autoFocus: focus, io: { getJson: (p) => call("GET", p), postJson: (p, b) => call("POST", p, b) } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  return <div ref={ref} className="term-body h-full" />;
}

function Watch({ job }: { job: Job }) {
  const log = useThreadLog(job);
  return <div className="dark h-full overflow-hidden text-ink">{jobAgent(job) ? <TranscriptView log={log} /> : <TerminalView job={job} log={log} />}</div>;
}

function TermWindow({ job, active, grid, onFocus, onMax, onClose }: { job: Job; active: boolean; grid: boolean; onFocus: () => void; onMax?: () => void; onClose: () => void }) {
  const { device, refresh, fail, toast } = useStore();
  const d = useDialogs();
  const dv = device(job.device_id);
  const live = !isDone(job);
  const agent = jobAgent(job) ?? programOf(job)?.agent;
  const interactive = !!job.spec.pty;
  const where = (job.spec.workspace as { type?: string; path?: string } | undefined)?.path;

  const stop = () => d.confirm({
    title: "Stop this terminal?", ok: "Stop",
    text: `${titleOf(job)} on ${dv?.info.name ?? "its device"} is ended. Anything it hasn't saved is lost.`,
    onOk: () => jobApi.action(job.id, "cancel").then(() => refresh()).then(() => toast("Stopped")),
  });
  const again = () => jobApi.rerun(job.spec).then(async (j) => { await refresh(); onClose(); navigate("terminals", j.id); }).catch(fail);

  return (
    <section onMouseDown={onFocus} aria-label={`${job.spec.name ?? "Terminal"} on ${dv?.info.name ?? "a device"}`}
      className={`flex min-h-0 flex-col overflow-hidden rounded-xl border bg-[#0b0b0c] transition-[border-color,box-shadow] duration-150 ${active ? "border-[rgb(255_255_245/0.22)] shadow-[0_0_0_1px_rgb(255_255_245/0.06),0_18px_50px_rgb(0_0_0/0.45)]" : "border-[rgb(255_255_245/0.1)] shadow-[0_10px_30px_rgb(0_0_0/0.3)]"}`}>
      <header className="flex h-9 shrink-0 items-center gap-2 border-b border-[rgb(255_255_245/0.07)] bg-[linear-gradient(180deg,#171718,#111112)] px-3 text-[12px] text-[#a3a29b]">
        {agent ? <AgentIcon agent={agent} size={14} /> : <SquareTerminal size={14} />}
        <span className="shrink-0 font-medium text-[#eeede8]">{titleOf(job)}</span>
        {!interactive && <span className="min-w-0 truncate text-[#6d6c67]">{jobTitle(job)}</span>}
        {dv && <span className="flex min-w-0 items-center gap-1.5"><span className="text-[#6d6c67]">on</span><PlatformIcon platform={dv.info.platform} size={12} /><span className="truncate">{dv.info.name}</span></span>}
        {where && <span className="hidden truncate font-mono text-[11px] text-[#6d6c67] xl:inline">{where}</span>}
        {!interactive && <span className="flex items-center gap-1 rounded bg-[rgb(255_255_245/0.06)] px-1.5 text-[11px]"><Eye size={11} />watching</span>}
        <span className="ml-auto flex shrink-0 items-center gap-1.5">
          <span className={`size-1.5 rounded-full ${live ? (isRunning(job) ? "pulse bg-[#4cc38a]" : "bg-[#e0ae42]") : job.state === "succeeded" ? "bg-[#6d6c67]" : "bg-[#ef6a5e]"}`} />
          <span>{live ? stateLabel(job.state) : `${stateLabel(job.state)} ${ago(job.finished_ms ?? job.created_ms)}`}</span>
          {job.mem_now_mb ? <span className="tabular-nums text-[#6d6c67]">{gb(job.mem_now_mb)}</span> : null}
        </span>
        <span className="flex items-center text-[#a3a29b] [&_button]:size-6 [&_button:hover]:bg-[rgb(255_255_245/0.08)] [&_button:hover]:text-white">
          {grid && onMax && <IconButton label="Open on its own" onClick={onMax}><Maximize2 size={12} /></IconButton>}
          {live && interactive && <IconButton label="Stop" onClick={stop}><Square size={11} /></IconButton>}
          {!live && interactive && <IconButton label="Start again" onClick={again}><RotateCw size={12} /></IconButton>}
          {(!live || !interactive) && <IconButton label="Close" onClick={onClose}><X size={13} /></IconButton>}
        </span>
      </header>
      <div className="min-h-0 flex-1">
        {job.state === "queued" ? <Waiting job={job} dv={dv} /> : interactive ? <XTerm id={job.id} focus={active && !grid} /> : <Watch job={job} />}
      </div>
    </section>
  );
}

/** A terminal that has not started yet says why, in the terminal's own voice. */
function Waiting({ job, dv }: { job: Job; dv: Device | undefined }) {
  const r = dv?.resources;
  const reserve = dv?.info.reserve_mb ?? 0;
  const why = job.pending_reason
    || r?.not_accepting_reason
    || (r && reserve && r.mem_available_mb - (job.spec.resources?.mem_mb ?? 0) < reserve ? `${dv!.info.name} has ${gb(r.mem_available_mb)} free and Mitochondria keeps ${gb(reserve)} free there` : null)
    || (dv && !dv.online ? `${dv.info.name} is offline` : "finding a device with room");
  return (
    <div className="flex h-full flex-col justify-center gap-1.5 px-6 font-mono text-[13px] text-[#a3a29b]">
      <div><span className="text-[#e0ae42]">●</span> Waiting to start{dv ? ` on ${dv.info.name}` : ""}</div>
      <div className="text-[#6d6c67]">  ⎿  {why}</div>
      <div className="mt-3 font-sans text-xs text-[#6d6c67]">It starts by itself once there is room. Free some memory there, or lower what Mitochondria keeps free in <a href="#/settings" className="text-[#d6d5d0] underline underline-offset-2">Settings</a>.</div>
    </div>
  );
}

// ----- the page ---------------------------------------------------------------------------

const CLOSED = "mito.terminals.closed";

export function Terminals({ route }: { route: Route }) {
  const { jobs, app } = useStore();
  const [view, setViewState] = useState<"tabs" | "grid">(() => (localStorage.getItem("mito.terminals.view") === "grid" ? "grid" : "tabs"));
  const setView = (v: "tabs" | "grid") => { localStorage.setItem("mito.terminals.view", v); setViewState(v); };
  const [closed, setClosed] = useState<Set<string>>(() => { try { return new Set(JSON.parse(localStorage.getItem(CLOSED) ?? "[]")); } catch { return new Set(); } });
  const [launch, setLaunch] = useState(false);

  const list = useMemo(() => {
    const now = Date.now();
    const keep = (j: Job) => !closed.has(j.id) && (!isDone(j) || now - (j.finished_ms ?? j.created_ms) < 6 * 3600_000);
    const terms = jobs.filter((j) => j.spec.pty && keep(j));
    const watching = jobs.filter((j) => !j.spec.pty && isRunning(j) && jobAgent(j) && !closed.has(j.id));
    return [...terms, ...watching].sort((a, b) => a.created_ms - b.created_ms);
  }, [jobs, closed]);

  const active = list.find((j) => j.id === route.id) ?? list.find((j) => j.spec.pty && !isDone(j)) ?? list[0];
  const close = (id: string) => {
    const next = new Set(closed); next.add(id);
    localStorage.setItem(CLOSED, JSON.stringify([...next].slice(-200)));
    setClosed(next);
    if (active?.id === id) { const other = list.find((j) => j.id !== id); navigate("terminals", other?.id ?? null); }
  };

  if (!app?.can_control) return null;
  return (
    <>
      <PageHeader crumbs={["Terminals"]}>
        {list.length > 0 && <Segmented value={view} onChange={setView} options={[{ id: "tabs", label: <><Rows3 size={13} />Tabs</> }, { id: "grid", label: <><LayoutGrid size={13} />Grid</> }]} />}
        <Button variant="primary" onClick={() => setLaunch(true)}><Plus size={13} />New terminal</Button>
      </PageHeader>

      {list.length === 0 ? (
        <div className="min-h-0 flex-1 overflow-auto">
          <div className="mx-auto max-w-[720px] px-6 py-12">
            <h1 className="g-title text-2xl font-semibold">Open a terminal on any device</h1>
            <p className="mt-1 mb-6 text-muted">Run Claude Code, Codex or a shell on any of your devices, right here. It keeps running when you close this window, and agents already at work show up here too.</p>
            <div className="g-surface rounded-xl border border-line p-4"><Launcher /></div>
          </div>
        </div>
      ) : view === "tabs" ? (
        <div className="flex min-h-0 flex-1 flex-col">
          <div role="tablist" aria-label="Terminals" className="flex h-11 shrink-0 items-end gap-1 overflow-x-auto px-3">
            {list.map((j) => {
              const agent = jobAgent(j) ?? programOf(j)?.agent;
              const on = j.id === active?.id;
              const dv = j.device_id;
              return (
                <div key={j.id} role="tab" aria-selected={on} tabIndex={0} onClick={() => navigate("terminals", j.id)} onKeyDown={(e) => { if (e.key === "Enter") navigate("terminals", j.id); }}
                  className={`group flex h-9 max-w-[240px] shrink-0 cursor-pointer items-center gap-2 rounded-t-lg border border-b-0 px-3 text-sm transition-colors ${on ? "border-[rgb(255_255_245/0.12)] bg-[#111112] text-[#eeede8]" : "border-transparent text-muted hover:bg-hover hover:text-ink"}`}>
                  {agent ? <AgentIcon agent={agent} size={13} /> : <SquareTerminal size={13} />}
                  <span className="truncate">{titleOf(j)}</span>
                  <TabDevice id={dv} />
                  <span className={`size-1.5 shrink-0 rounded-full ${isDone(j) ? "bg-faint" : isRunning(j) ? "pulse bg-ok" : "bg-warn"}`} />
                  {(isDone(j) || !j.spec.pty) && (
                    <button type="button" aria-label="Close" onClick={(e) => { e.stopPropagation(); close(j.id); }} className="-mr-1 flex size-5 items-center justify-center rounded opacity-0 hover:bg-hover group-hover:opacity-100"><X size={12} /></button>
                  )}
                </div>
              );
            })}
            <button type="button" aria-label="New terminal" title="New terminal" onClick={() => setLaunch(true)} className="mb-1 flex size-7 shrink-0 items-center justify-center rounded-md text-muted hover:bg-hover hover:text-ink"><Plus size={14} /></button>
          </div>
          <div className="flex min-h-0 flex-1 px-3 pb-3">
            {active && <div className="flex min-h-0 flex-1 flex-col [&>section]:flex-1 [&>section]:rounded-tl-none"><TermWindow key={active.id} job={active} active grid={false} onFocus={() => {}} onClose={() => close(active.id)} /></div>}
          </div>
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto p-3">
          <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(540px, 1fr))", gridAutoRows: "380px" }}>
            {list.map((j) => (
              <TermWindow key={j.id} job={j} grid active={j.id === active?.id} onFocus={() => { if (j.id !== active?.id) navigate("terminals", j.id); }}
                onMax={() => { setView("tabs"); navigate("terminals", j.id); }} onClose={() => close(j.id)} />
            ))}
          </div>
        </div>
      )}

      {launch && (
        <Modal title="New terminal" width={640} onClose={() => setLaunch(false)}>
          <Launcher onDone={() => setLaunch(false)} footer={(btn) => <div className="flex justify-end gap-2 border-t border-line pt-3"><Button onClick={() => setLaunch(false)}>Cancel</Button>{btn}</div>} />
        </Modal>
      )}
    </>
  );
}

function TabDevice({ id }: { id: string | null | undefined }) {
  const { device } = useStore();
  const dv = device(id);
  if (!dv) return null;
  return <span className="flex shrink-0 items-center gap-1 text-[11px] text-faint"><PlatformIcon platform={dv.info.platform} size={11} /><span className="max-w-[90px] truncate">{dv.info.name}</span></span>;
}
