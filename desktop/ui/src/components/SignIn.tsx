import { mountTerminal } from "@shared/terminal.js";
import { Check, ChevronDown, Copy, ExternalLink, Lock, ShieldCheck, SquareTerminal } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { app as appApi, call, jobs as jobApi } from "../lib/api";
import { agentName, isDone } from "../lib/format";
import { deviceCode, needsSignIn, signInLink, signInScript } from "../lib/signin";
import { useStore } from "../lib/store";
import type { Job } from "../lib/types";
import { THEME } from "../pages/Terminals";
import { Pixel } from "./Pixel";
import { SignInScene } from "./SignInScene";
import { Button, Modal } from "./ui";

/* Signing an agent in on another device. The agent's own login runs in a
   private terminal on that device: its output isn't stored anywhere, the
   link it prints opens in this computer's browser, and the login it saves
   stays in the device's files. The dialog explains that first, shows it
   (See more), then hosts the terminal until the device reports it's in. */

export const SAFE_LINE = "Your login is created on this device and stays there. This terminal isn't recorded.";

type Phase = "intro" | "terminal";

export function SignIn({ deviceId, agent = "claude", onClose }: { deviceId: string; agent?: string; onClose: () => void }) {
  const { devices, refresh, fail } = useStore();
  const dv = devices.find((d) => d.info.device_id === deviceId);
  const name = dv?.info.name ?? "this device";
  const who = agentName(agent);
  const [phase, setPhase] = useState<Phase>("intro");
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [job, setJob] = useState<Job | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [ended, setEnded] = useState(false);
  const signedIn = phase === "terminal" && !!dv && dv.online && !needsSignIn(dv, agent);
  const jobRef = useRef<Job | null>(null);
  jobRef.current = job;

  const start = async () => {
    setBusy(true);
    try {
      const j = await jobApi.openTerminal({
        name: `Sign in ${who}`, script: signInScript(agent, dv), device: deviceId, mem_mb: 512, cols: 110, rows: 26, private: true,
      });
      setJob(j);
      setEnded(false);
      setLink(null);
      setCode(null);
      setPhase("terminal");
      void refresh();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  // Watch the terminal for the sign-in link, and for the job ending.
  useEffect(() => {
    if (!job || signedIn) return;
    let stop = false;
    const tick = async () => {
      try {
        const [logs, now] = await Promise.all([jobApi.logs(job.id, null), jobApi.get(job.id)]);
        if (stop) return;
        const out = logs.map((c) => c.data).join("");
        const l = signInLink(out);
        if (l) setLink(l);
        setCode(deviceCode(out));
        if (isDone(now)) { setEnded(true); void refresh(); }
      } catch { /* try again next tick */ }
    };
    void tick();
    const t = setInterval(tick, 1200);
    return () => { stop = true; clearInterval(t); };
  }, [job, signedIn, refresh]);

  // Leaving before it's done stops the terminal; nothing stays open on the device.
  useEffect(() => () => {
    const j = jobRef.current;
    if (j) jobApi.action(j.id, "cancel").catch(() => {});
  }, []);

  const title = signedIn ? `${who} is signed in on ${name}` : `Sign ${who} in on ${name}`;
  const footer = signedIn ? (
    <Button variant="primary" onClick={onClose}>Done</Button>
  ) : phase === "intro" ? (
    <>
      <Button onClick={onClose}>Not now</Button>
      <Button variant="primary" disabled={busy || !dv?.online} onClick={start}><SquareTerminal size={14} />{busy ? "Opening" : "Open sign-in terminal"}</Button>
    </>
  ) : ended ? (
    <>
      <Button onClick={onClose}>Close</Button>
      <Button variant="primary" disabled={busy} onClick={start}>Try again</Button>
    </>
  ) : (
    <Button onClick={onClose}>Cancel</Button>
  );

  return (
    <Modal title={title} onClose={onClose} width={phase === "intro" && more ? 720 : 640} footer={footer}>
      {signedIn ? (
        <Done name={name} who={who} />
      ) : phase === "intro" ? (
        <div className="space-y-4">
          <div className="dot-tile relative flex items-center gap-3 overflow-hidden rounded-lg border border-line p-3" style={{ "--tint": "#7fe0bf" } as React.CSSProperties}>
            <Pixel name="cell" height={28} />
            <div className="min-w-0">
              <div className="font-medium">{name}</div>
              <div className="text-xs text-muted">{who} is installed here but isn't signed in, so {who} jobs skip this device for now.</div>
            </div>
          </div>
          <ol className="space-y-2.5">
            {[
              `A private terminal opens on ${name}, running ${who}.`,
              `${who} shows a sign-in link. Open it here, approve, and paste the code back into the terminal.`,
              `${who} saves the login on ${name}. Jobs can run there straight away.`,
            ].map((t, i) => (
              <li key={i} className="flex gap-3 text-[13.5px]">
                <span className="signin-num">{i + 1}</span>
                <span className="pt-px text-ink">{t}</span>
              </li>
            ))}
          </ol>
          <div className="signin-safe flex gap-3 rounded-lg p-3">
            <ShieldCheck size={18} className="mt-px shrink-0" style={{ color: "var(--green)" }} />
            <div>
              <div className="text-[13.5px] font-medium">{SAFE_LINE}</div>
              <p className="mt-1 text-xs text-muted">The link and the one-time code pass through memory only. Mitochondria never sees your password, and you can read every line the terminal prints.</p>
            </div>
          </div>
          <button type="button" onClick={() => setMore((v) => !v)} aria-expanded={more} className="flex items-center gap-1.5 text-[13px] font-medium text-muted hover:text-ink">
            <ChevronDown size={14} className={`transition-transform ${more ? "rotate-180" : ""}`} />{more ? "Show less" : "See more: how it works"}
          </button>
          {more && <div className="fade-in rounded-lg border border-line p-3"><SignInScene device={name} /></div>}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 rounded-md border border-line px-2 py-1 text-muted"><Lock size={12} />Private terminal on {name} · not recorded</span>
            <span className="flex-1" />
            {link && <CopyButton text={link} label="Copy link" />}
            {link && (
              <Button variant="primary" className="h-7" onClick={() => appApi.openSignIn(link).catch(fail)}><ExternalLink size={13} />Open sign-in page</Button>
            )}
          </div>
          {code && !ended && <DeviceCode code={code} />}
          {job && <Term id={job.id} />}
          <p className="text-xs text-muted">
            {ended ? `The terminal closed before ${who} finished signing in.`
              : code ? "Open the sign-in page, sign in, and enter the code above. Nothing to paste back: this finishes on its own."
              : link ? "Approve in your browser. The page then shows a code: paste it below and press Send (Ctrl+V works in the terminal too)."
              : STARTING[agent]?.(who, name) ?? `${who} is starting on ${name}.`}
          </p>
          {link && !code && !ended && job && <PasteCode jobId={job.id} />}
        </div>
      )}
    </Modal>
  );
}

/** What to expect while an agent's sign-in starts, by agent. */
const STARTING: Record<string, (who: string, name: string) => string> = {
  claude: (who, name) => `${who} is starting on ${name}. If it asks how to sign in, choose your Claude account.`,
  codex: (who, name) => `${who} is asking OpenAI for a one-time code on ${name}.`,
  gemini: (who, name) => `${who} is starting on ${name}. If it asks how to sign in, choose Login with Google.`,
  opencode: (who, name) => `${who} is starting on ${name}. Pick the provider to sign in to, then follow its steps.`,
};

/** Copies `text`, and says so for a moment. */
function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1400); }).catch(() => {});
  return <Button className="h-7" onClick={copy}>{copied ? <Check size={13} /> : <Copy size={13} />}{copied ? "Copied" : label}</Button>;
}

/** The one-time code a device sign-in asks for, big enough to read across the room. */
function DeviceCode({ code }: { code: string }) {
  return (
    <div className="flex items-center gap-3 rounded-lg border border-line px-3 py-2">
      <span className="text-xs text-muted">Your code</span>
      <span className="flex-1 font-mono text-lg font-semibold tracking-[0.2em] text-ink">{code}</span>
      <CopyButton text={code} />
    </div>
  );
}

/** A box for the code the sign-in page shows, sent to the terminal with Enter. */
function PasteCode({ jobId }: { jobId: string }) {
  const { fail } = useStore();
  const [text, setText] = useState("");
  const send = () => {
    const v = text.trim();
    if (!v) return;
    jobApi.input(jobId, `${v}\r`).then(() => setText("")).catch(fail);
  };
  return (
    <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); send(); }}>
      <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste the code from the sign-in page" spellCheck={false} autoComplete="off"
        className="h-8 min-w-0 flex-1 rounded-md border border-line bg-transparent px-2.5 font-mono text-[12.5px] outline-none focus:border-ink" />
      <Button type="submit" variant="primary" className="h-8" disabled={!text.trim()}>Send</Button>
    </form>
  );
}

function Term({ id }: { id: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    return mountTerminal(el, { jobId: id, theme: THEME, fontSize: 12.5, autoFocus: true, io: { getJson: (p) => call("GET", p), postJson: (p, b) => call("POST", p, b) } });
  }, [id]);
  return <div className="h-[300px] overflow-hidden rounded-lg bg-[#0b0b0c] p-2"><div ref={ref} className="term-body h-full" /></div>;
}

function Done({ name, who }: { name: string; who: string }) {
  return (
    <div className="flex flex-col items-center py-6 text-center">
      <div className="signin-done"><Pixel name="cell" height={40} /></div>
      <div className="mt-4 text-[15px] font-semibold">Signed in on {name}</div>
      <p className="mt-1 max-w-sm text-[13px] text-muted">{who} jobs can run there now. The login lives in {name}'s own files; sign out there to remove it.</p>
    </div>
  );
}
