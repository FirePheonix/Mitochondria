import { Pixel } from "../components/Pixel";
import { AGENTS_KEY, ConnectAgents } from "../components/ConnectAgents";
import { AgentPrompt } from "../components/AgentPrompt";
import { ArrowUp, Bot, Cpu, Layers, MemoryStick, Pause, Play, Smartphone, Terminal } from "lucide-react";
import { useState } from "react";
import { app as appApi, jobs as jobApi } from "../lib/api";
import { AGENT_KINDS, agentName, gb, greeting, isRunning } from "../lib/format";
import { hrefOf, navigate } from "../lib/router";
import { useStore } from "../lib/store";
import { AgentIcon } from "../components/AgentIcon";
import { useDialogs } from "../components/dialogs";
import { AgentChip, DeviceChip, JobRow } from "../components/jobparts";
import { PageHeader } from "../components/layout";
import { Button, Dot, Empty, Segmented, Select, StateIcon } from "../components/ui";
import { ago } from "../lib/format";

export function Home() {
  const store = useStore();
  const { app, devices, jobs, sessions, cluster, toast, fail, refresh } = store;
  const dlg = useDialogs();
  const [mode, setMode] = useState<"command" | "agent">("command");
  const [agent, setAgent] = useState("claude");
  const [device, setDevice] = useState("");
  const [text, setText] = useState("");
  // Until the agents here are connected (or the card is hidden), Home offers it first.
  const [showAgents, setShowAgents] = useState(() => localStorage.getItem(AGENTS_KEY) !== "done");
  if (!app) return null;

  const online = devices.filter((d) => d.online);
  const free = cluster?.mem_available_mb ?? online.reduce((s, d) => s + d.resources.mem_available_mb, 0);
  const running = jobs.filter(isRunning).length;
  const agents = [...new Set([...AGENT_KINDS, ...online.flatMap((d) => d.info.agents.map((a) => a.kind))])];
  const togglePause = () => appApi.setSharing({ ...app.sharing, paused: !app.sharing.paused }).then((a) => { store.setApp(a); toast(a.sharing.paused ? "Sharing paused" : "Sharing resumed"); }).catch(fail);

  const send = async () => {
    const t = text.trim();
    if (!t) return;
    try {
      const j = mode === "agent" ? await jobApi.startAgent({ agent, prompt: t, device: device || undefined, timeout_secs: 1800 }) : await jobApi.runCommand({ script: t, device: device || undefined });
      setText("");
      toast(mode === "agent" ? `${agentName(agent)} is on it` : "Command started");
      navigate("jobs", j.id);
      void refresh();
    } catch (e) { fail(e); }
  };

  if (!app.can_control) {
    return (
      <>
        <PageHeader crumbs={["Home"]} />
        <div className="flex-1 overflow-auto"><Empty icon={<Cpu size={18} />} title="This computer only shares" action={<Button onClick={() => navigate("settings", "device")}>This device</Button>}>
          It joined with a worker-only code, so it lends its CPU and memory but can't see jobs or other devices. To control the network from here, join again with a Mitochondria app code.
        </Empty></div>
      </>
    );
  }

  const stats = [
    { icon: <Dot tone="green" />, px: "cell" as const, tint: "#7fe0bf", label: "Devices online", value: `${online.length} of ${devices.length}`, to: "devices" as const },
    { icon: <MemoryStick size={14} />, px: "atp" as const, tint: "#ffcf3a", label: "Free memory · ATP", value: gb(free), to: "devices" as const },
    { icon: <Dot tone="blue" pulse={running > 0} />, px: "ribosome" as const, tint: "#ff6fa8", label: "Running now", value: String(running), to: "jobs" as const },
    { icon: <Cpu size={14} />, px: "nucleus" as const, tint: "#9b7bff", label: "CPU cores", value: String(cluster?.cpu_cores ?? online.reduce((s, d) => s + d.resources.cpu_cores, 0)), to: "devices" as const },
  ];

  return (
    <>
      <PageHeader crumbs={["Home"]}>
        <Button onClick={() => dlg.runCommand()}><Terminal size={13} />Run command</Button>
      </PageHeader>
      <div className="min-h-0 flex-1 overflow-auto">
        <div className="mx-auto max-w-[860px] space-y-7 px-6 py-8">
          <div className="relative">
            <Pixel name="mito" height={26} className="mb-3" label="Mitochondria" />
            <h1 className="g-title text-2xl font-semibold">{greeting()}</h1>
            <p className="mt-1 text-muted">Run a command or hand a task to an agent. Mitochondria puts it on whichever device has the most room.</p>
          </div>

          {showAgents && <ConnectAgents onDone={() => { localStorage.setItem(AGENTS_KEY, "done"); setShowAgents(false); }} />}

          <div className="grid grid-cols-4 gap-3">
            {stats.map((s) => (
              <a key={s.label} href={hrefOf(s.to)} className="dot-tile g-tile relative overflow-hidden rounded-lg border border-line p-3 no-underline" style={{ "--tint": s.tint } as React.CSSProperties}>
                <div className="flex items-center gap-1.5 text-xs text-faint">{s.icon}{s.label}</div>
                <div className="mt-1 text-xl font-semibold tabular-nums">{s.value}</div>
                <Pixel name={s.px} height={18} still className="absolute right-2.5 top-2.5 opacity-80" />
              </a>
            ))}
          </div>

          <div className="rounded-xl border border-line-strong g-surface focus-within:border-ink">
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} spellCheck={false} aria-label={mode === "command" ? "Command" : "Prompt"}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(); } }}
              placeholder={mode === "command" ? "Run a command, like npm test or python train.py" : `Ask ${agentName(agent)} to do something`}
              className="block w-full resize-none bg-transparent px-3.5 pt-3 text-base outline-none placeholder:text-faint" />
            <div className="flex items-center gap-2 px-2.5 pb-2.5">
              <Segmented value={mode} onChange={setMode} options={[{ id: "command", label: <><Terminal size={12} />Command</> }, { id: "agent", label: <><Bot size={12} />Agent</> }]} />
              {mode === "agent" && (
                <div className="flex items-center gap-1.5"><AgentIcon agent={agent} size={14} />
                  <Select aria-label="Agent" value={agent} onChange={(e) => setAgent(e.target.value)} className="h-7 w-auto!">{agents.map((a) => <option key={a} value={a}>{agentName(a)}</option>)}</Select></div>
              )}
              <Select aria-label="Device" value={device} onChange={(e) => setDevice(e.target.value)} className="h-7 w-auto!"><option value="">Best device</option>{online.map((d) => <option key={d.info.device_id} value={d.info.device_id}>{d.info.name}</option>)}</Select>
              <button type="button" aria-label="Run" title="Run (Enter)" onClick={send} className="ml-auto flex size-7 items-center justify-center rounded-full g-primary"><ArrowUp size={14} /></button>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button onClick={() => { setMode("command"); setText("cargo test --workspace"); }}><Terminal size={13} />Run the test suite on the best device</Button>
            <Button onClick={() => dlg.newSession({ agent: "claude", prompt: "Review the uncommitted changes in this repo and list anything risky." })}><Bot size={13} />Ask Claude to review the open changes</Button>
            {app.worker && <Button onClick={togglePause}>{app.sharing.paused ? <><Play size={13} />Resume sharing this computer</> : <><Pause size={13} />Pause sharing this computer</>}</Button>}
            {app.is_admin && <Button onClick={() => navigate("settings", "network")}><Smartphone size={13} />Add a device</Button>}
          </div>

          <AgentPrompt />

          <section>
            <div className="mb-2 flex items-center justify-between"><h2 className="font-semibold">Recent sessions</h2><a href={hrefOf("sessions")} className="text-sm text-muted">See all</a></div>
            <div className="g-surface overflow-hidden rounded-lg border border-line">
              {sessions.length === 0 ? <p className="p-5 text-center text-muted">{store.sessionsUnsupported ? "Update the network to use sessions." : "Agent sessions show up here."}</p>
                : sessions.slice(0, 5).map((s) => (
                  <a key={s.id} href={hrefOf("sessions", s.id)} className="flex h-10 items-center gap-2.5 border-b border-line px-3 no-underline last:border-0 hover:bg-hover">
                    <StateIcon state={s.state} /><span className="min-w-0 flex-1 truncate">{s.title}</span>
                    <AgentChip agent={s.agent} /><DeviceChip name={s.device_name} /><span className="w-14 text-right text-xs text-faint">{ago(Date.parse(s.updated_at))}</span>
                  </a>
                ))}
            </div>
          </section>

          <section>
            <div className="mb-2 flex items-center justify-between"><h2 className="font-semibold">Recent jobs</h2><a href={hrefOf("jobs")} className="text-sm text-muted">See all</a></div>
            {jobs.length === 0 ? <div className="g-surface rounded-lg border border-line p-5 text-center text-muted"><Layers size={16} className="mx-auto mb-2" />Nothing has run yet. Type a command above and press Enter.</div>
              : <div className="g-surface overflow-hidden rounded-lg border border-line">{jobs.slice(0, 6).map((j) => <JobRow key={j.id} job={j} selected={false} />)}</div>}
          </section>
        </div>
      </div>
    </>
  );
}
