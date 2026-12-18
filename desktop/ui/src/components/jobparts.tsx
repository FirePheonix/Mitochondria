import { Cpu } from "lucide-react";
import { PlatformIcon } from "./PlatformIcon";
import type { Device, Job } from "../lib/types";
import { ago, dur, gb, jobAgent, jobKindLabel, jobNote, jobTitle, shortId, agentName, isDone } from "../lib/format";
import { hrefOf, navigate } from "../lib/router";
import { useStore } from "../lib/store";
import { AgentIcon } from "./AgentIcon";
import { Chip, StateIcon } from "./ui";
import { Terminal as TerminalIcon } from "lucide-react";

export const platformIcon = (p: string, size = 14) =>
  <PlatformIcon platform={p} size={size} />;

export function AgentChip({ agent }: { agent: string }) {
  return <Chip><AgentIcon agent={agent} size={12} />{agentName(agent)}</Chip>;
}

export function DeviceChip({ device, name }: { device?: Device; name?: string }) {
  const label = device?.info.name ?? name;
  if (!label) return null;
  return <Chip>{device ? platformIcon(device.info.platform, 11) : <Cpu size={11} />}{label}</Chip>;
}

export function JobChips({ job }: { job: Job }) {
  const { deviceName, device } = useStore();
  const agent = jobAgent(job);
  const mem = job.mem_now_mb ?? job.spec.resources?.mem_mb;
  const run = job.started_ms ? dur((job.finished_ms || Date.now()) - job.started_ms) : null;
  return (
    <>
      {agent ? <AgentChip agent={agent} /> : <Chip><TerminalIcon size={11} />{jobKindLabel(job)}</Chip>}
      {job.device_id && <DeviceChip device={device(job.device_id)} name={deviceName(job.device_id) ?? job.device_id} />}
      {mem ? <Chip className="hidden tabular-nums xl:inline-flex">{gb(mem)}</Chip> : null}
      <span className="w-14 shrink-0 text-right text-xs tabular-nums text-faint">{isDone(job) && run ? run : ago(job.created_ms)}</span>
    </>
  );
}

/** A dense list row: id, state, title, then property chips. */
export function JobRow({ job, selected, onSelect, slot = false }: { job: Job; selected: boolean; onSelect?: () => void; slot?: boolean }) {
  const command = !jobAgent(job);
  return (
    <a href={hrefOf("jobs", job.id)} onDoubleClick={() => navigate("jobs", job.id, true)} onClick={onSelect} data-selected={selected}
      className={`mark flex h-11 items-center gap-3 border-b border-line pr-4 no-underline transition-colors duration-150 ${slot ? "pl-9" : "pl-4"} ${selected ? "bg-active" : "hover:bg-hover"}`}>
      <StateIcon state={job.state} />
      <span className={`min-w-0 flex-1 truncate ${command ? "font-mono text-[12.5px] text-ink/75" : "text-base"}`}>{jobTitle(job)}</span>
      <span className="flex shrink-0 items-center gap-1.5"><JobChips job={job} /></span>
      <span className="hidden w-[58px] shrink-0 text-right font-mono text-[11px] text-faint lg:inline">{shortId(job.id)}</span>
    </a>
  );
}

export function JobCard({ job, selected }: { job: Job; selected: boolean }) {
  const { deviceName } = useStore();
  const agent = jobAgent(job);
  return (
    <a href={hrefOf("jobs", job.id)} onDoubleClick={() => navigate("jobs", job.id, true)}
      className={`block rounded-lg border g-tile p-2.5 no-underline hover:border-line-strong ${selected ? "border-ink" : "border-line"}`}>
      <div className="mb-1 flex items-center gap-2 text-xs text-faint"><span className="font-mono">{shortId(job.id)}</span><span className="ml-auto">{ago(job.created_ms)}</span></div>
      <div className="line-clamp-2 text-base">{jobTitle(job)}</div>
      <div className="mt-1.5 truncate text-xs text-muted">{jobNote(job)}</div>
      <div className="mt-2 flex items-center gap-1.5">
        {agent ? <AgentChip agent={agent} /> : <Chip><TerminalIcon size={11} />{jobKindLabel(job)}</Chip>}
        {job.device_id && <span className="truncate text-xs text-faint">{deviceName(job.device_id)}</span>}
      </div>
    </a>
  );
}
