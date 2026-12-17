import { ThreadLog, type Entry } from "@shared/agent-events.js";
import { ansiToSpans } from "@shared/ansi.js";
import { mountTerminal } from "@shared/terminal.js";
import { Check, ChevronRight, FileDiff, Wrench } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { call, jobs as jobApi } from "../lib/api";
import type { Job } from "../lib/types";
import { isDone } from "../lib/format";

const PAGE = 1000;
const SHOW = 300;

/** Follows a job's stored log and keeps a ThreadLog (transcript + raw terminal text) current. */
export function useThreadLog(job: Job | undefined) {
  const [, setVer] = useState(0);
  const log = useRef<ThreadLog | null>(null);
  const id = job?.id;
  const done = job ? isDone(job) : false;
  const doneRef = useRef(done);
  doneRef.current = done;

  useEffect(() => {
    if (!id) return;
    const t = new ThreadLog();
    log.current = t;
    let dead = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const pull = async () => {
      try {
        for (let i = 0; i < 40; i++) {
          const chunks = await jobApi.logs(id, t.after);
          if (dead) return;
          for (const c of chunks ?? []) t.ingest(c);
          if (!chunks || chunks.length < PAGE) break;
        }
        if (doneRef.current && !t.final) t.finish();
        setVer(t.ver);
      } catch { /* retried on the next tick */ }
      if (!dead && !(doneRef.current && t.final)) timer = setTimeout(pull, 1500);
    };
    void pull();
    return () => { dead = true; clearTimeout(timer); };
  }, [id]);
  return log.current;
}

// ----- transcript -----------------------------------------------------------------

function EntryView({ e }: { e: Entry }) {
  switch (e.kind) {
    case "text":
      return <p className="whitespace-pre-wrap break-words leading-6">{e.text}</p>;
    case "call":
      return (
        <div className="flex items-start gap-2 text-muted">
          <Wrench size={13} className="mt-1 shrink-0" />
          <div className="min-w-0"><span className="font-medium text-ink">{e.tool}</span> <span className="break-words font-mono text-xs">{e.title}</span></div>
        </div>
      );
    case "result":
      return (
        <pre className={`ml-5 max-h-60 overflow-auto rounded-md border border-line bg-raised p-2 font-mono text-xs leading-[17px] ${e.error ? "text-bad" : "text-muted"}`}>
          {e.lines.join("\n")}{e.more > 0 ? `\n+${e.more} more lines` : ""}
        </pre>
      );
    case "diff":
      return (
        <div className="ml-5 overflow-hidden rounded-md border border-line">
          <div className="flex items-center gap-1.5 border-b border-line bg-raised px-2 py-1 font-mono text-xs"><FileDiff size={12} />{e.file}</div>
          <pre className="max-h-60 overflow-auto p-2 font-mono text-xs leading-[17px]">
            {e.lines.map((l, i) => <div key={i} className={l.op === "+" ? "text-ok" : l.op === "-" ? "text-bad" : "text-faint"}>{l.op} {l.text}</div>)}
            {e.more > 0 && <div className="text-faint">+{e.more} more lines</div>}
          </pre>
        </div>
      );
    default:
      return <pre className="whitespace-pre-wrap break-words font-mono text-xs text-muted">{e.text}</pre>;
  }
}

export function TranscriptView({ log }: { log: ThreadLog | null }) {
  const [shown, setShown] = useState(SHOW);
  const box = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const entries = log?.tr?.entries() ?? [];
  const todos = log?.tr?.todos() ?? [];
  const start = Math.max(0, entries.length - shown);
  const ver = log?.ver;

  useEffect(() => {
    const el = box.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [ver]);

  if (!log?.tr) return <p className="p-4 text-muted">Waiting for the first output.</p>;
  return (
    <div ref={box} className="h-full overflow-auto px-4 py-3" onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40; }}>
      {todos.length > 0 && (
        <ul className="mb-3 space-y-1 rounded-md border border-line p-2.5">
          {todos.map((t, i) => (
            <li key={i} className={`flex items-center gap-2 ${t.done ? "text-faint line-through" : t.active ? "font-medium" : "text-muted"}`}>
              {t.done ? <Check size={13} className="text-ok" /> : <ChevronRight size={13} />}{t.text}
            </li>
          ))}
        </ul>
      )}
      {start > 0 && <button type="button" className="mb-3 text-sm text-muted underline hover:text-ink" onClick={() => setShown((n) => n + SHOW)}>Show {Math.min(SHOW, start)} earlier of {start}</button>}
      <div className="space-y-2.5">{entries.slice(start).map((e, i) => <EntryView key={start + i} e={e} />)}</div>
      {log.tr.dropped() ? <p className="mt-3 text-xs text-faint">Older output was trimmed.</p> : null}
    </div>
  );
}

// ----- terminal --------------------------------------------------------------------

const TERM_LINES = 1500;
const ansiColor = (c: string | null) => c ?? undefined;

export function TerminalView({ job, log }: { job: Job; log: ThreadLog | null }) {
  return job.spec.pty ? <LiveTerminal id={job.id} /> : <OutputView log={log} />;
}

function LiveTerminal({ id }: { id: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    return mountTerminal(el, { jobId: id, io: { getJson: (p) => call("GET", p), postJson: (p, b) => call("POST", p, b) } });
  }, [id]);
  return <div ref={ref} className="xterm-host" />;
}

function OutputView({ log }: { log: ThreadLog | null }) {
  const box = useRef<HTMLPreElement>(null);
  const stick = useRef(true);
  const ver = log?.ver;
  const lines = useMemo(() => {
    const all = ansiToSpans(log?.term ?? "");
    return all.length > TERM_LINES ? all.slice(-TERM_LINES) : all;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ver]);
  useEffect(() => {
    const el = box.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [ver]);
  if (!log) return <p className="p-4 text-muted">Waiting for output.</p>;
  return (
    <pre ref={box} onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40; }}
      className="h-full overflow-auto bg-[#0d0f12] p-3 font-mono text-xs leading-[17px] text-[#d8dde4]">
      {lines.length === 0 && <span className="text-[#6c6e78]">No output yet.</span>}
      {lines.map((spans, i) => (
        <div key={i} className="min-h-[17px] whitespace-pre-wrap break-all">
          {spans.map((s, k) => (
            <span key={k} style={{ color: ansiColor(s.fg), backgroundColor: ansiColor(s.bg), fontWeight: s.bold ? 600 : undefined, opacity: s.dim ? 0.6 : undefined, fontStyle: s.italic ? "italic" : undefined, textDecoration: s.underline ? "underline" : undefined }}>{s.text}</span>
          ))}
        </div>
      ))}
    </pre>
  );
}
