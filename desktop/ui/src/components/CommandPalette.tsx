import { Bot, CornerDownLeft, Cpu, Home, Layers, ListChecks, Moon, Pause, Play, Plus, Search, Settings, Smartphone, Terminal, Timer, Workflow } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { app as appApi } from "../lib/api";
import { jobTitle, agentName } from "../lib/format";
import { navigate, type Page } from "../lib/router";
import { useStore } from "../lib/store";
import { useTheme } from "../lib/theme";
import { AgentIcon } from "./AgentIcon";
import { useDialogs } from "./dialogs";

interface Item { id: string; group: string; label: string; hint?: string; icon: ReactNode; run: () => void }

export function CommandPalette({ onClose }: { onClose: () => void }) {
  const store = useStore();
  const d = useDialogs();
  const [pref, setTheme] = useTheme();
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const { app, sessions, jobs } = store;

  const items = useMemo<Item[]>(() => {
    if (!app) return [];
    const go = (page: Page, label: string, icon: ReactNode): Item => ({ id: `go-${page}`, group: "Go to", label, icon, run: () => navigate(page) });
    const out: Item[] = [];
    if (app.can_control) {
      out.push(
        { id: "new-session", group: "Actions", label: "New session", hint: "Start an agent", icon: <Plus size={14} />, run: () => d.newSession() },
        { id: "run-command", group: "Actions", label: "Run a command", icon: <Terminal size={14} />, run: () => d.runCommand() },
      );
    }
    if (app.is_admin) out.push({ id: "pair", group: "Actions", label: "Pair a device", hint: "Get a one-time code", icon: <Smartphone size={14} />, run: () => navigate("settings", "network") });
    if (app.worker) {
      out.push({
        id: "sharing", group: "Actions", label: app.sharing.paused ? "Resume sharing this computer" : "Pause sharing this computer",
        icon: app.sharing.paused ? <Play size={14} /> : <Pause size={14} />,
        run: () => appApi.setSharing({ ...app.sharing, paused: !app.sharing.paused }).then(store.setApp).then(() => store.toast(app.sharing.paused ? "Sharing resumed" : "Sharing paused")).catch(store.fail),
      });
    }
    out.push({ id: "theme", group: "Actions", label: `Theme: ${pref === "dark" ? "switch to light" : "switch to dark"}`, icon: <Moon size={14} />, run: () => setTheme(pref === "dark" ? "light" : "dark") });
    if (app.can_control) {
      out.push(
        go("home", "Home", <Home size={14} />), go("sessions", "Sessions", <Layers size={14} />), go("jobs", "Jobs", <ListChecks size={14} />),
        go("devices", "Devices", <Cpu size={14} />), go("loom", "Loom", <Workflow size={14} />), go("schedules", "Schedules", <Timer size={14} />),
      );
    } else out.push(go("home", "Home", <Home size={14} />));
    out.push(go("settings", "Settings", <Settings size={14} />));
    for (const s of sessions.filter((x) => x.resumable).slice(0, 8)) {
      out.push({ id: `cont-${s.id}`, group: "Continue a session", label: s.title, hint: agentName(s.agent), icon: <AgentIcon agent={s.agent} size={14} />, run: () => navigate("sessions", s.id) });
    }
    for (const j of jobs.slice(0, 40)) {
      out.push({ id: `job-${j.id}`, group: "Jobs", label: jobTitle(j), hint: j.id, icon: <Bot size={14} />, run: () => navigate("jobs", j.id) });
    }
    return out;
  }, [app, sessions, jobs, pref, d, store, setTheme]);

  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const hit = items.filter((i) => words.every((w) => `${i.label} ${i.hint ?? ""} ${i.group}`.toLowerCase().includes(w)));
    return q ? hit.slice(0, 30) : hit.filter((i) => i.group !== "Jobs").slice(0, 30);
  }, [items, q]);

  useEffect(() => setSel(0), [q]);
  useEffect(() => { list.current?.querySelector(`[data-i="${sel}"]`)?.scrollIntoView({ block: "nearest" }); }, [sel]);

  const choose = (i: Item | undefined) => { if (!i) return; onClose(); i.run(); };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(shown.length - 1, s + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); choose(shown[sel]); }
    else if (e.key === "Escape") onClose();
  };

  let lastGroup = "";
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 px-4 pt-[14vh]" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-label="Command palette" className="fade-in w-[560px] max-w-full overflow-hidden rounded-xl bg-surface shadow-[var(--shadow)]" onKeyDown={onKey}>
        <div className="flex items-center gap-2 border-b border-line px-3">
          <Search size={15} className="text-faint" />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type a command or search" spellCheck={false}
            className="h-11 flex-1 bg-transparent text-base outline-none placeholder:text-faint" />
        </div>
        <div ref={list} className="max-h-[48vh] overflow-auto p-1.5">
          {shown.length === 0 && <p className="px-3 py-6 text-center text-muted">Nothing matches</p>}
          {shown.map((i, n) => {
            const head = i.group !== lastGroup ? i.group : null;
            lastGroup = i.group;
            return (
              <div key={i.id}>
                {head && <div className="px-2 pb-1 pt-2 text-xs font-medium text-faint">{head}</div>}
                <button type="button" data-i={n} onMouseMove={() => setSel(n)} onClick={() => choose(i)}
                  className={`flex h-8 w-full items-center gap-2.5 rounded-md px-2 text-left ${n === sel ? "bg-active" : ""}`}>
                  <span className="text-muted">{i.icon}</span>
                  <span className="min-w-0 flex-1 truncate">{i.label}</span>
                  {i.hint && <span className="shrink-0 font-mono text-xs text-faint">{i.hint}</span>}
                  {n === sel && <CornerDownLeft size={12} className="text-faint" />}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
