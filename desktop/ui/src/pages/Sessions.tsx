import { ArrowUpCircle, History, Layers, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { ago, isDone, shortId } from "../lib/format";
import { hrefOf, navigate, type Route } from "../lib/router";
import { useStore } from "../lib/store";
import type { Session } from "../lib/types";
import { Dropdown, SearchBox } from "../components/controls";
import { useDialogs } from "../components/dialogs";
import { DeviceChip } from "../components/jobparts";
import { AgentIcon } from "../components/AgentIcon";
import { PageHeader } from "../components/layout";
import { JobPeek } from "../components/Peek";
import { Button, Chip, Empty, GroupHeader, StateIcon } from "../components/ui";

type Filter = "all" | "active" | "resumable";

function SessionRow({ s, selected }: { s: Session; selected: boolean }) {
  const { device } = useStore();
  const updated = Date.parse(s.updated_at);
  const sum = s.summary;
  return (
    <a href={hrefOf("sessions", s.id)} onDoubleClick={() => navigate("sessions", s.id, true)} data-selected={selected}
      className={`mark flex h-11 items-center gap-3 border-b border-line px-4 no-underline transition-colors duration-150 ${selected ? "bg-active" : "hover:bg-hover"}`}>
      <AgentIcon agent={s.agent} size={16} />
      <StateIcon state={s.state} />
      <span className="min-w-0 flex-1 truncate text-base">{s.title}</span>
      <span className="flex shrink-0 items-center gap-1.5">
        {s.jobs.length > 1 && <Chip title="Steps in this session"><History size={11} />{s.jobs.length}</Chip>}
        {sum && (sum.added != null || sum.removed != null) && <Chip className="tabular-nums"><span className="text-ok">+{sum.added ?? 0}</span><span className="text-bad">-{sum.removed ?? 0}</span></Chip>}
        <DeviceChip device={device(s.device_id)} name={s.device_name} />
        {s.resumable && isDone({ state: s.state }) && <Chip className="bg-accent-soft! text-accent-text!"><ArrowUpCircle size={11} />Continue</Chip>}
        <span className="w-14 text-right text-xs tabular-nums text-faint">{ago(updated)}</span>
      </span>
      <span className="hidden w-[58px] shrink-0 text-right font-mono text-[11px] text-faint lg:inline">{shortId(s.id)}</span>
    </a>
  );
}

export function Sessions({ route }: { route: Route }) {
  const { sessions, sessionsUnsupported, app, jobs } = useStore();
  const d = useDialogs();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");

  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return sessions.filter((s) =>
      (filter === "all" || (filter === "active" ? !isDone({ state: s.state }) : s.resumable))
      && words.every((w) => `${s.id} ${s.title} ${s.agent} ${s.device_name} ${s.summary?.text ?? ""}`.toLowerCase().includes(w)));
  }, [sessions, q, filter]);

  if (!app?.can_control) return null;
  const active = shown.filter((s) => !isDone({ state: s.state }));
  const ended = shown.filter((s) => isDone({ state: s.state }));
  const current = route.id ? sessions.find((s) => s.id === route.id) : undefined;
  const hasPanel = !!route.id && !!current;

  return (
    <>
      <PageHeader crumbs={["Sessions"]}>
        <Button variant="primary" onClick={() => d.newSession()}><Plus size={13} />New session</Button>
      </PageHeader>
      {route.id && route.full && current ? <JobPeek jobId={current.id} session={current} full page="sessions" /> : (
        <div className="flex min-h-0 flex-1">
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex h-10 shrink-0 items-center gap-2 border-b border-line px-4">
              <SearchBox value={q} onChange={setQ} placeholder="Search sessions" />
              <Dropdown label="Show" value={filter} onChange={setFilter} options={[{ id: "all", label: "All" }, { id: "active", label: "Working now" }, { id: "resumable", label: "Can continue" }]} />
              <span className="ml-auto text-xs text-faint">{shown.length} of {sessions.length}</span>
            </div>
            <div className="min-h-0 flex-1 overflow-auto">
              {sessionsUnsupported ? (
                <Empty icon={<Layers size={18} />} title="Update the network to use sessions">
                  The coordinator on this network is older than this app. Update it, then your agent sessions show up here and can be continued.
                </Empty>
              ) : sessions.length === 0 ? (
                <Empty icon={<Layers size={18} />} title={jobs.length ? "No sessions yet" : "No sessions yet"} action={<Button variant="primary" onClick={() => d.newSession()}><Plus size={13} />New session</Button>}>
                  Start an agent and its work shows up here. When a session stops, you can pick it up again from where it left off.
                </Empty>
              ) : shown.length === 0 ? <Empty title="Nothing matches">Try another filter or search.</Empty> : (
                <>
                  {active.length > 0 && <Group title="Working now" items={active} sel={route.id} />}
                  {ended.length > 0 && <Group title="Stopped" items={ended} sel={route.id} />}
                </>
              )}
            </div>
          </div>
          {hasPanel && <JobPeek key={current.id} jobId={current.id} session={current} full={false} page="sessions" />}
        </div>
      )}
    </>
  );
}

function Group({ title, items, sel }: { title: string; items: Session[]; sel: string | null }) {
  return (
    <section>
      <GroupHeader label={title} count={items.length} />
      {items.map((s) => <SessionRow key={s.id} s={s} selected={sel === s.id} />)}
    </section>
  );
}
