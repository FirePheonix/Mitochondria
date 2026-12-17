import { ChevronDown, ChevronRight, Filter, LayoutGrid, List, ListChecks, Pause, Play, Plus, Square, Terminal, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { jobs as jobApi } from "../lib/api";
import { COLUMNS, jobAgent, jobTitle, jobWhat, stateCol, type Column } from "../lib/format";
import { type Route } from "../lib/router";
import { useStore } from "../lib/store";
import type { Job } from "../lib/types";
import { Dropdown, SearchBox } from "../components/controls";
import { useDialogs } from "../components/dialogs";
import { JobCard, JobRow } from "../components/jobparts";
import { PageHeader } from "../components/layout";
import { JobPeek } from "../components/Peek";
import { Button, Empty, IconButton, Segmented, StateIcon } from "../components/ui";

type Group = "state" | "device" | "agent" | "none";
const read = <T extends string>(k: string, d: T): T => (localStorage.getItem(`weft.${k}`) as T) || d;

export function Jobs({ route }: { route: Route }) {
  const { jobs, app, deviceName, toast, fail, refresh } = useStore();
  const d = useDialogs();
  const [view, setViewState] = useState<"list" | "board">(() => read("jobs.view", "list"));
  const [group, setGroup] = useState<Group>(() => read("jobs.group", "state"));
  const [state, setState] = useState<"all" | Column>("all");
  const [agent, setAgent] = useState("all");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [sel, setSel] = useState<Set<string>>(new Set());
  const setView = (v: "list" | "board") => { localStorage.setItem("weft.jobs.view", v); setViewState(v); };

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.key.toLowerCase() === "b" && !e.ctrlKey && !e.metaKey && !el.matches("input, textarea, select") && !el.closest(".xterm")) setView(view === "list" ? "board" : "list");
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [view]);

  const agents = useMemo(() => [...new Set(jobs.map(jobAgent).filter((x): x is string => !!x))], [jobs]);
  const list = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return jobs.filter((j) => (state === "all" || stateCol(j.state) === state) && (agent === "all" || jobAgent(j) === agent)
      && words.every((w) => `${j.id} ${jobTitle(j)} ${jobWhat(j)} ${deviceName(j.device_id) ?? ""}`.toLowerCase().includes(w)));
  }, [jobs, q, state, agent, deviceName]);

  const groups = useMemo(() => {
    const m = new Map<string, { label: string; items: Job[]; state?: string }>();
    const put = (key: string, label: string, j: Job, st?: string) => { const g = m.get(key) ?? { label, items: [], state: st }; g.items.push(j); m.set(key, g); };
    if (group === "none") list.forEach((j) => put("all", "All jobs", j));
    else if (group === "state") {
      for (const c of COLUMNS) m.set(c.id, { label: c.label, items: [], state: c.id === "queued" ? "queued" : c.id === "running" ? "running" : c.id === "finished" ? "succeeded" : "failed" });
      list.forEach((j) => m.get(stateCol(j.state))!.items.push(j));
    } else if (group === "device") list.forEach((j) => put(j.device_id ?? "none", j.device_id ? deviceName(j.device_id) ?? j.device_id : "No device yet", j));
    else list.forEach((j) => put(jobAgent(j) ?? "shell", jobAgent(j) ?? "Shell and commands", j));
    return [...m.entries()].filter(([, g]) => g.items.length > 0);
  }, [list, group, deviceName]);

  const bulk = async (what: "pause" | "resume" | "cancel") => {
    const ids = [...sel];
    const res = await Promise.allSettled(ids.map((id) => jobApi.action(id, what)));
    const bad = res.filter((r) => r.status === "rejected").length;
    if (bad) fail(new Error(`${ids.length - bad} done, ${bad} couldn't ${what}`)); else toast(`${what === "cancel" ? "Cancelled" : what === "pause" ? "Paused" : "Resumed"} ${ids.length} job${ids.length === 1 ? "" : "s"}`);
    setSel(new Set());
    void refresh();
  };
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });

  if (!app?.can_control) return null;
  const peek = route.id && !route.full;
  return (
    <>
      <PageHeader crumbs={["Jobs", view === "list" ? "List" : "Board"]}>
        <Segmented value={view} onChange={setView} options={[{ id: "list", label: <><List size={13} />List</>, title: "List (B)" }, { id: "board", label: <><LayoutGrid size={13} />Board</>, title: "Board (B)" }]} />
        <Button onClick={() => d.runCommand()}><Terminal size={13} />Run command</Button>
        <Button variant="primary" onClick={() => d.newSession()}><Plus size={13} />New session</Button>
      </PageHeader>
      {route.id && route.full ? <JobPeek jobId={route.id} full page="jobs" /> : (
        <div className="flex min-h-0 flex-1">
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex h-10 shrink-0 items-center gap-2 border-b border-line px-4">
              <SearchBox value={q} onChange={setQ} placeholder="Search jobs" />
              <Dropdown icon={<Filter size={12} />} label="State" value={state} onChange={setState} options={[{ id: "all", label: "All" }, ...COLUMNS.map((c) => ({ id: c.id, label: c.label }))]} />
              {agents.length > 0 && <Dropdown label="Agent" value={agent} onChange={setAgent} options={[{ id: "all", label: "All" }, ...agents.map((a) => ({ id: a, label: a }))]} />}
              {view === "list" && <Dropdown label="Group by" value={group} onChange={(g) => { localStorage.setItem("weft.jobs.group", g); setGroup(g); }} options={[{ id: "state", label: "State" }, { id: "device", label: "Device" }, { id: "agent", label: "Agent" }, { id: "none", label: "None" }]} align="right" />}
              <span className="ml-auto text-xs text-faint">{list.length} of {jobs.length}</span>
            </div>
            <div className="min-h-0 flex-1 overflow-auto">
              {jobs.length === 0 ? (
                <Empty icon={<ListChecks size={18} />} title="No jobs yet" action={<Button variant="primary" onClick={() => d.newSession()}><Plus size={13} />New session</Button>}>
                  Run a command or an agent and Weft puts it on the device with the most room.
                </Empty>
              ) : list.length === 0 ? <Empty title="Nothing matches">Try another filter or search.</Empty>
              : view === "board" ? (
                <div className="flex h-full gap-3 overflow-x-auto p-4">
                  {COLUMNS.map((c) => {
                    const items = list.filter((j) => stateCol(j.state) === c.id);
                    return (
                      <div key={c.id} className="flex w-[272px] shrink-0 flex-col rounded-lg bg-raised">
                        <div className="flex h-9 items-center gap-2 px-3 font-medium"><StateIcon state={c.id === "queued" ? "queued" : c.id === "running" ? "running" : c.id === "finished" ? "succeeded" : "failed"} />{c.label}<span className="text-xs font-normal text-faint">{items.length}</span></div>
                        <div className="min-h-0 flex-1 space-y-2 overflow-auto px-2 pb-2">
                          {items.length ? items.map((j) => <JobCard key={j.id} job={j} selected={route.id === j.id} />) : <p className="px-2 py-6 text-center text-xs text-faint">{c.empty}</p>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : groups.map(([key, g]) => {
                const collapsed = open[key] === false;
                return (
                  <section key={key}>
                    {group !== "none" && (
                      <button type="button" onClick={() => setOpen((o) => ({ ...o, [key]: collapsed }))} className="sticky top-0 z-10 flex h-8 w-full items-center gap-2 border-b border-line bg-raised px-4 text-left font-medium">
                        {collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                        {g.state && <StateIcon state={g.state} />}{g.label}<span className="text-xs font-normal text-faint">{g.items.length}</span>
                      </button>
                    )}
                    {!collapsed && g.items.map((j) => (
                      <div key={j.id} className="group relative">
                        <label className={`absolute left-1 top-0 z-10 flex h-10 w-4 items-center ${sel.has(j.id) || sel.size ? "" : "opacity-0 group-hover:opacity-100"}`}>
                          <input type="checkbox" aria-label={`Select ${jobTitle(j)}`} checked={sel.has(j.id)} onChange={() => toggle(j.id)} className="size-3 accent-[var(--ink)]" />
                        </label>
                        <JobRow job={j} selected={route.id === j.id} />
                      </div>
                    ))}
                  </section>
                );
              })}
            </div>
            {sel.size > 0 && (
              <div className="flex h-11 shrink-0 items-center gap-2 border-t border-line bg-raised px-4">
                <span className="font-medium">{sel.size} selected</span>
                <Button size="sm" onClick={() => bulk("pause")}><Pause size={12} />Pause</Button>
                <Button size="sm" onClick={() => bulk("resume")}><Play size={12} />Resume</Button>
                <Button size="sm" variant="danger" onClick={() => bulk("cancel")}><Square size={12} />Cancel</Button>
                <IconButton label="Clear selection" className="ml-auto" onClick={() => setSel(new Set())}><X size={14} /></IconButton>
              </div>
            )}
          </div>
          {peek && <JobPeek key={route.id} jobId={route.id!} full={false} page="jobs" />}
        </div>
      )}
    </>
  );
}
