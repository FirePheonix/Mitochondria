import { Play, Terminal } from "lucide-react";
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { jobs as jobApi } from "../lib/api";
import { AGENT_KINDS, agentName, gb } from "../lib/format";
import { navigate } from "../lib/router";
import { useStore } from "../lib/store";
import { AgentIcon } from "./AgentIcon";
import { Button, Field, Input, Modal, Select, Textarea } from "./ui";
import { CommandPalette } from "./CommandPalette";
import { Shortcuts } from "./Shortcuts";
import { SignIn } from "./SignIn";
import { HowItWorks } from "./HowItWorks";

interface NewSessionOpts { agent?: string; prompt?: string; device?: string }
interface ConfirmOpts { title: string; text: string; ok: string; onOk: () => Promise<unknown> | unknown }

interface Dialogs {
  newSession: (o?: NewSessionOpts) => void;
  runCommand: (script?: string) => void;
  palette: (initial?: string) => void;
  shortcuts: () => void;
  confirm: (o: ConfirmOpts) => void;
  /** Sign an agent in on a device, in a private terminal there. */
  signIn: (device: string, agent?: string) => void;
  /** The anatomy and the stories, on one sheet. */
  howItWorks: () => void;
  open: boolean;
}

const Ctx = createContext<Dialogs | null>(null);
export const useDialogs = () => {
  const c = useContext(Ctx);
  if (!c) throw new Error("useDialogs outside DialogProvider");
  return c;
};

type State =
  | { kind: "session"; o: NewSessionOpts }
  | { kind: "command"; script: string }
  | { kind: "palette"; q: string }
  | { kind: "shortcuts" }
  | { kind: "confirm"; o: ConfirmOpts }
  | { kind: "signin"; device: string; agent: string }
  | { kind: "how" }
  | null;

export function DialogProvider({ children }: { children: ReactNode }) {
  const [s, setS] = useState<State>(null);
  const close = useCallback(() => setS(null), []);
  const value = useMemo<Dialogs>(() => ({
    newSession: (o = {}) => setS({ kind: "session", o }),
    runCommand: (script = "") => setS({ kind: "command", script }),
    palette: (initial = "") => setS((p) => (p?.kind === "palette" && p.q === initial ? null : { kind: "palette", q: initial })),
    shortcuts: () => setS({ kind: "shortcuts" }),
    confirm: (o) => setS({ kind: "confirm", o }),
    signIn: (device, agent = "claude") => setS({ kind: "signin", device, agent }),
    howItWorks: () => setS({ kind: "how" }),
    open: s != null,
  }), [s]);
  return (
    <Ctx.Provider value={value}>
      {children}
      {s?.kind === "session" && <NewSession opts={s.o} onClose={close} />}
      {s?.kind === "command" && <RunCommand script={s.script} onClose={close} />}
      {s?.kind === "palette" && <CommandPalette key={s.q} initial={s.q} onClose={close} />}
      {s?.kind === "shortcuts" && <Shortcuts onClose={close} />}
      {s?.kind === "confirm" && <Confirm o={s.o} onClose={close} />}
      {s?.kind === "signin" && <SignIn deviceId={s.device} agent={s.agent} onClose={close} />}
      {s?.kind === "how" && <HowItWorks onClose={close} />}
    </Ctx.Provider>
  );
}

function Confirm({ o, onClose }: { o: ConfirmOpts; onClose: () => void }) {
  const { fail } = useStore();
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={o.title} onClose={onClose} width={420}
      footer={<>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" disabled={busy} onClick={async () => { setBusy(true); try { await o.onOk(); onClose(); } catch (e) { setBusy(false); fail(e); } }}>{o.ok}</Button>
      </>}>
      <p className="text-muted">{o.text}</p>
    </Modal>
  );
}

function useDeviceOptions() {
  const { devices } = useStore();
  const online = devices.filter((d) => d.online);
  const agents = [...new Set([...AGENT_KINDS, ...online.flatMap((d) => d.info.agents.map((a) => a.kind))])];
  return { online, agents };
}

function NewSession({ opts, onClose }: { opts: NewSessionOpts; onClose: () => void }) {
  const { fail, toast, refresh } = useStore();
  const { online, agents } = useDeviceOptions();
  const [agent, setAgent] = useState(opts.agent ?? "claude");
  const [prompt, setPrompt] = useState(opts.prompt ?? "");
  const [device, setDevice] = useState(opts.device ?? "");
  const [repo, setRepo] = useState("");
  const [timeout, setTimeoutSecs] = useState("1800");
  const [busy, setBusy] = useState(false);
  const installed = (k: string) => online.some((d) => d.info.agents.some((a) => a.kind === k));

  const submit = async () => {
    if (!prompt.trim()) return;
    setBusy(true);
    try {
      const j = await jobApi.startAgent({ agent, prompt: prompt.trim(), device: device || undefined, repo: repo.trim() || undefined, timeout_secs: Number(timeout) || undefined });
      onClose();
      toast(`${agentName(agent)} is on it`);
      navigate("jobs", j.id);
      void refresh();
    } catch (e) { fail(e); setBusy(false); }
  };

  return (
    <Modal title="New session" onClose={onClose} width={560}
      footer={<>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" disabled={busy || !prompt.trim()} onClick={submit}><Play size={13} />Start</Button>
      </>}>
      <div className="space-y-4" onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void submit(); }}>
        <div>
          <span className="mb-1 block text-xs font-medium text-muted">Agent</span>
          <div className="flex flex-wrap gap-1.5">
            {agents.map((k) => (
              <button key={k} type="button" aria-pressed={agent === k} onClick={() => setAgent(k)}
                className={`inline-flex h-8 items-center gap-2 rounded-md border px-2.5 text-sm ${agent === k ? "border-ink bg-hover font-medium" : "border-line-strong text-muted hover:bg-hover"}`}>
                <AgentIcon agent={k} size={15} />{agentName(k)}
                {!installed(k) && <span className="text-[10px] text-faint">not found</span>}
              </button>
            ))}
          </div>
        </div>
        <Field label="Prompt">
          <Textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Fix the failing tests and explain what was wrong" className="min-h-28" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Device">
            <Select value={device} onChange={(e) => setDevice(e.target.value)}>
              <option value="">Auto (most free memory)</option>
              {online.map((d) => <option key={d.info.device_id} value={d.info.device_id}>{d.info.name} - {gb(d.schedulable_mb)} free</option>)}
            </Select>
          </Field>
          <Field label="Time limit (seconds)"><Input type="number" min={1} value={timeout} onChange={(e) => setTimeoutSecs(e.target.value)} /></Field>
        </div>
        <Field label="Git repository (optional)"><Input value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="https://github.com/you/app" spellCheck={false} /></Field>
      </div>
    </Modal>
  );
}

function RunCommand({ script: initial, onClose }: { script: string; onClose: () => void }) {
  const { fail, toast, refresh } = useStore();
  const { online } = useDeviceOptions();
  const [script, setScript] = useState(initial);
  const [device, setDevice] = useState("");
  const [mem, setMem] = useState("256");
  const [timeout, setTimeoutSecs] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!script.trim()) return;
    setBusy(true);
    try {
      const j = await jobApi.runCommand({ script: script.trim(), device: device || undefined, mem_mb: Number(mem) || 256, timeout_secs: Number(timeout) || undefined });
      onClose();
      toast("Command started");
      navigate("jobs", j.id);
      void refresh();
    } catch (e) { fail(e); setBusy(false); }
  };

  return (
    <Modal title="Run a command" onClose={onClose} width={520}
      footer={<>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" disabled={busy || !script.trim()} onClick={submit}><Terminal size={13} />Run</Button>
      </>}>
      <div className="space-y-4" onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void submit(); }}>
        <Field label="Command"><Textarea className="font-mono" value={script} onChange={(e) => setScript(e.target.value)} placeholder="cargo test --release" spellCheck={false} /></Field>
        <Field label="Device">
          <Select value={device} onChange={(e) => setDevice(e.target.value)}>
            <option value="">Auto (most free memory)</option>
            {online.map((d) => <option key={d.info.device_id} value={d.info.device_id}>{d.info.name} - {gb(d.schedulable_mb)} free</option>)}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Memory to reserve (MB)"><Input type="number" min={16} value={mem} onChange={(e) => setMem(e.target.value)} /></Field>
          <Field label="Time limit (seconds)"><Input type="number" min={1} value={timeout} onChange={(e) => setTimeoutSecs(e.target.value)} placeholder="none" /></Field>
        </div>
      </div>
    </Modal>
  );
}

