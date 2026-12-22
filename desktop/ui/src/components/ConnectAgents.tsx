import { Check, ChevronDown, Copy, PlugZap, X } from "lucide-react";
import { useEffect, useState } from "react";
import { agents as agentsApi, type AgentLine } from "../lib/api";
import { agentName } from "../lib/format";
import { useStore } from "../lib/store";
import { AgentIcon } from "./AgentIcon";
import { Pixel } from "./Pixel";
import { Button } from "./ui";

/* Letting the coding agents on this computer use Mitochondria. Claude Code
   (and Codex, Gemini CLI, OpenCode) reach your devices through Mitochondria's
   MCP server; Connect puts that server in each agent's own settings and logs
   the mito command in to this network. Then you restart the agent and ask. */

export const AGENTS_KEY = "mito.agents";

export const TRY_PROMPTS = [
  "Use mito to show my devices and how much memory each has free.",
  "Use mito to run the test suite on whichever of my devices has the most free memory, and tell me what failed.",
  "Split this into subagents with mito, one per package, on my other devices, and bring their changes back for me to review.",
];

export function ConnectAgents({ onDone, compact = false }: { onDone?: () => void; compact?: boolean }) {
  const { fail } = useStore();
  const [lines, setLines] = useState<AgentLine[] | null>(null);
  const [mito, setMito] = useState("mito");
  const [note, setNote] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [manual, setManual] = useState(false);

  useEffect(() => {
    agentsApi.status().then((s) => { setLines(s.agents); setMito(s.mito); }).catch(() => setLines([]));
  }, []);

  const connect = async () => {
    setBusy(true);
    try {
      const r = await agentsApi.connect();
      setLines(r.agents);
      setNote(r.note);
      setDone(r.agents.some((a) => a.state === "connected"));
      if (r.agents.some((a) => a.state === "connected")) localStorage.setItem(AGENTS_KEY, "done");
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const found = (lines ?? []).filter((a) => a.state !== "missing");
  const claude = found.some((a) => a.agent === "claude");

  return (
    <div className="connect-card relative overflow-hidden rounded-xl border border-line p-5">
      {onDone && <button type="button" onClick={onDone} aria-label="Hide" className="absolute right-3 top-3 text-faint hover:text-ink"><X size={15} /></button>}
      <div className="flex items-start gap-4">
        {!compact && <div className="connect-sprite"><Pixel name="nucleus" height={36} /></div>}
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-semibold">{done ? "Your agents can use Mitochondria" : "Let your agents use Mitochondria"}</h2>
          <p className="mt-1 max-w-[62ch] text-[13px] leading-relaxed text-muted">
            {done
              ? `Restart ${claude ? "Claude Code" : "your agent"} (close it and start it again in your terminal) so it picks up the mito tools, then ask it for something like:`
              : "Claude Code and other agents on this computer can hand work to your devices through Mitochondria's MCP server, on this laptop, the nucleus. Connect adds it to each agent's own settings and logs the mito command in to this network. Nothing else in their settings changes."}
          </p>

          {done ? (
            <div className="mt-3 space-y-2">
              {TRY_PROMPTS.map((p) => <Prompt key={p} text={p} />)}
            </div>
          ) : (
            <ul className="mt-3 flex flex-wrap gap-2">
              {lines == null && <li className="text-[12.5px] text-faint">Looking for agents…</li>}
              {lines?.map((a) => (
                <li key={a.agent} className={`agent-pill ${a.state}`} title={a.detail}>
                  <AgentIcon agent={a.agent} size={13} />{agentName(a.agent)}
                  <span className="text-faint">· {a.state === "missing" ? "not installed" : a.state === "failed" ? "couldn't connect" : a.state === "connected" ? "connected" : "found"}</span>
                </li>
              ))}
            </ul>
          )}
          {done && lines && (
            <p className="mt-3 text-[12px] text-faint">{lines.filter((a) => a.state === "connected").map((a) => agentName(a.agent)).join(", ")} connected.{lines.some((a) => a.state === "failed") && ` ${lines.filter((a) => a.state === "failed").map((a) => `${agentName(a.agent)}: ${a.detail}`).join("; ")}`}</p>
          )}
          {note && <p className="mt-2 text-[12px] text-warn">{note}</p>}

          {!done && (
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <Button variant="primary" disabled={busy || found.length === 0} onClick={connect}><PlugZap size={14} />{busy ? "Connecting" : "Connect agents"}</Button>
              {lines && found.length === 0 && <span className="text-[12.5px] text-muted">No coding agents found on this computer. Install Claude Code, then come back.</span>}
              <button type="button" onClick={() => setManual((v) => !v)} className="inline-flex items-center gap-1 text-[12.5px] text-muted hover:text-ink">
                <ChevronDown size={13} className={manual ? "rotate-180" : ""} />Set it up by hand
              </button>
            </div>
          )}
          {manual && !done && (
            <div className="mt-3 space-y-2 text-[12.5px] text-muted">
              <p>In a terminal on this computer:</p>
              <Prompt text={`claude mcp add --scope user mito -- "${mito}" mcp`} mono />
              <p>Any other MCP client: the server is <span className="font-mono">mito mcp</span> on stdio.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Prompt({ text, mono = false }: { text: string; mono?: boolean }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(text).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
  };
  return (
    <div className="prompt-row">
      <span className={`min-w-0 flex-1 ${mono ? "font-mono text-[12px]" : "text-[13px] text-ink"}`}>{text}</span>
      <button type="button" onClick={copy} aria-label="Copy" className="shrink-0 text-faint hover:text-ink">{copied ? <Check size={14} /> : <Copy size={14} />}</button>
    </div>
  );
}
