import { Check, ChevronDown, Copy, Sparkles } from "lucide-react";
import { useState } from "react";
import { agentPrompt } from "../lib/agentPrompt";
import { useStore } from "../lib/store";
import { Button } from "./ui";

/* The prompt that gets Claude Code, Codex, Gemini CLI or OpenCode working across all
   of your devices: it installs the mito tools if they're missing, names the devices
   that are online and what each is good for, and asks for the changes back for review. */

export function AgentPrompt({ className = "" }: { className?: string }) {
  const { devices } = useStore();
  const [copied, setCopied] = useState(false);
  const [open, setOpen] = useState(false);
  const text = agentPrompt(devices);
  const copy = () =>
    navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600); }).catch(() => {});
  return (
    <div className={`connect-card rounded-xl border border-line p-4 ${className}`}>
      <div className="flex items-start gap-3">
        <Sparkles size={16} className="mt-0.5 shrink-0" style={{ color: "#9b7bff" }} />
        <div className="min-w-0 flex-1">
          <h2 className="text-[14.5px] font-semibold">Prompt for your agents</h2>
          <p className="mt-0.5 max-w-[64ch] text-[13px] leading-relaxed text-muted">
            Paste it into Claude Code, Codex, Gemini CLI or OpenCode on any of your computers, then add your task. It sets up the mito tools if they're missing and spreads the work over your devices.
          </p>
        </div>
        <Button variant="primary" onClick={copy}>{copied ? <Check size={13} /> : <Copy size={13} />}{copied ? "Copied" : "Copy prompt"}</Button>
      </div>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="mt-2 ml-7 inline-flex items-center gap-1 text-[12.5px] text-muted hover:text-ink">
        <ChevronDown size={13} className={`transition-transform ${open ? "rotate-180" : ""}`} />{open ? "Hide the prompt" : "Read the prompt"}
      </button>
      {open && <pre className="prompt-row fade-in mt-2 ml-7 max-h-64 overflow-auto whitespace-pre-wrap font-mono text-[12px] leading-relaxed text-ink">{text}</pre>}
    </div>
  );
}
