import {
  ChevronsUpDown, Cpu, HelpCircle, Home, Layers, ListChecks, LogOut, Moon, PanelLeft, Plus, Search, Settings, Smartphone, Sun, Timer, Workflow,
} from "lucide-react";
import { createContext, Fragment, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { isRunning, jobTitle, stripScheme, jobAgent } from "../lib/format";
import { hrefOf, navigate, type Page, type Route } from "../lib/router";
import { useStore } from "../lib/store";
import { useTheme } from "../lib/theme";
import { AgentIcon } from "./AgentIcon";
import { useDialogs } from "./dialogs";
import { Avatar, Button, Dot, IconButton, Kbd } from "./ui";

// ----- sidebar visibility --------------------------------------------------------

const Layout = createContext<{ sidebar: boolean; toggle: () => void }>({ sidebar: true, toggle: () => {} });
export const useLayout = () => useContext(Layout);

export function LayoutProvider({ children }: { children: ReactNode }) {
  const [sidebar, setSidebar] = useState(() => localStorage.getItem("weft.sidebar") !== "off");
  const toggle = () => setSidebar((v) => { localStorage.setItem("weft.sidebar", v ? "off" : "on"); return !v; });
  useEffect(() => {
    const on = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") { e.preventDefault(); toggle(); } };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);
  return <Layout.Provider value={{ sidebar, toggle }}>{children}</Layout.Provider>;
}

// ----- page header (52 px): breadcrumbs, then the page's controls ------------------

export function PageHeader({ crumbs, children }: { crumbs: ReactNode[]; children?: ReactNode }) {
  const { sidebar, toggle } = useLayout();
  return (
    <header className="drag flex h-[52px] shrink-0 items-center gap-2 border-b border-line pl-4" style={{ paddingRight: "var(--win-controls, 16px)", ...(sidebar ? {} : { paddingLeft: "var(--mac-inset, 16px)" }) }}>
      {!sidebar && <IconButton label="Show sidebar" onClick={toggle} className="no-drag -ml-1"><PanelLeft size={16} /></IconButton>}
      <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-base">
        {crumbs.map((c, i) => (
          <Fragment key={i}>
            {i > 0 && <span className="text-faint">/</span>}
            <span className={`truncate ${i === crumbs.length - 1 ? "font-medium" : "text-muted"}`}>{c}</span>
          </Fragment>
        ))}
      </nav>
      <div className="no-drag ml-auto flex items-center gap-2">{children}</div>
    </header>
  );
}

// ----- sidebar -------------------------------------------------------------------

const NAV: { page: Page; label: string; icon: ReactNode; control?: boolean }[] = [
  { page: "home", label: "Home", icon: <Home size={15} /> },
  { page: "sessions", label: "Sessions", icon: <Layers size={15} />, control: true },
  { page: "jobs", label: "Jobs", icon: <ListChecks size={15} />, control: true },
  { page: "devices", label: "Devices", icon: <Cpu size={15} />, control: true },
  { page: "loom", label: "Loom", icon: <Workflow size={15} />, control: true },
  { page: "schedules", label: "Schedules", icon: <Timer size={15} />, control: true },
];

function NavLink({ href, active, icon, label, count, live }: { href: string; active: boolean; icon: ReactNode; label: string; count?: number | string; live?: boolean }) {
  return (
    <a href={href} aria-current={active ? "page" : undefined}
      className={`flex h-7 items-center gap-2 rounded-md px-2 text-base no-underline ${active ? "bg-active font-medium" : "text-muted hover:bg-hover hover:text-ink"}`}>
      {icon}
      <span className="flex-1 truncate">{label}</span>
      {count != null && count !== 0 && <span className={`text-xs tabular-nums ${live ? "text-info" : "text-faint"}`}>{count}</span>}
    </a>
  );
}

export function Sidebar({ route }: { route: Route }) {
  const store = useStore();
  const d = useDialogs();
  const { app, jobs, devices, sessions } = store;
  const { toggle } = useLayout();
  const [theme, setTheme] = useTheme();
  const [menu, setMenu] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const on = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) setMenu(false); };
    document.addEventListener("mousedown", on);
    return () => document.removeEventListener("mousedown", on);
  }, [menu]);
  if (!app) return null;

  const running = jobs.filter(isRunning).length;
  const online = devices.filter((x) => x.online).length;
  const counts: Partial<Record<Page, { n: number | string; live?: boolean }>> = {
    sessions: { n: sessions.filter((s) => s.state === "running").length || sessions.length },
    jobs: running ? { n: running, live: true } : { n: jobs.length },
    devices: { n: online },
  };
  const working = jobs.filter((j) => isRunning(j) && j.spec.kind.type === "agent").slice(0, 5);
  const netName = app.mode === "host" ? `${app.name}'s network` : stripScheme(app.url) || "Network";
  const dark = document.documentElement.classList.contains("dark");

  return (
    <aside className="flex h-full w-[248px] shrink-0 flex-col border-r border-line bg-sidebar">
      <div className="drag flex h-[52px] shrink-0 items-center gap-1 pr-2" style={{ paddingLeft: "var(--mac-inset, 10px)" }}>
        <div ref={wrap} className="no-drag relative min-w-0 flex-1">
          <button type="button" onClick={() => setMenu((v) => !v)} aria-haspopup="menu" aria-expanded={menu}
            className="flex h-9 w-full items-center gap-2 rounded-md px-1.5 text-left hover:bg-hover">
            <Avatar name={netName} size={24} />
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block truncate text-base font-semibold">{netName}</span>
              <span className="block truncate text-xs text-faint">{app.machine.hostname}</span>
            </span>
            <ChevronsUpDown size={13} className="text-faint" />
          </button>
          {menu && (
            <div role="menu" className="fade-in absolute left-0 top-10 z-40 w-[232px] rounded-lg bg-surface p-1 shadow-[var(--shadow)]">
              <div className="px-2.5 py-2">
                <div className="flex items-center gap-1.5 text-sm font-medium">
                  <Dot tone={store.netError ? "red" : app.worker && app.worker.state !== "connected" ? "orange" : "green"} />
                  {store.netError ? "Can't reach the coordinator" : app.mode === "host" ? "Hosting" : "Joined"}
                </div>
                <div className="mt-0.5 break-all font-mono text-xs text-faint">{app.mode === "host" ? app.lan_address || "this computer" : stripScheme(app.url)}</div>
              </div>
              <hr className="my-1 border-line" />
              {app.is_admin && <MenuItem icon={<Smartphone size={14} />} onClick={() => { setMenu(false); navigate("settings", "network"); }}>Add a device</MenuItem>}
              <MenuItem icon={<Settings size={14} />} onClick={() => { setMenu(false); navigate("settings"); }}>Settings</MenuItem>
              <MenuItem icon={<LogOut size={14} />} onClick={() => { setMenu(false); navigate("settings", "network"); }}>Leave network</MenuItem>
            </div>
          )}
        </div>
        <IconButton label="Hide sidebar (Ctrl+B)" onClick={toggle} className="no-drag"><PanelLeft size={15} /></IconButton>
      </div>

      <div className="space-y-1.5 px-2 pb-1">
        {app.can_control && <Button variant="primary" className="w-full justify-start" onClick={() => d.newSession()}><Plus size={14} />New session<span className="ml-auto"><Kbd>N</Kbd></span></Button>}
        <button type="button" onClick={d.palette}
          className="flex h-7 w-full items-center gap-2 rounded-md border border-line px-2 text-muted hover:bg-hover">
          <Search size={13} /><span className="flex-1 text-left">Search</span><Kbd>Ctrl K</Kbd>
        </button>
      </div>

      <nav className="mt-1 space-y-px px-2" aria-label="Pages">
        {NAV.filter((n) => !n.control || app.can_control).map((n) => (
          <NavLink key={n.page} href={hrefOf(n.page)} active={route.page === n.page} icon={n.icon} label={n.label} count={counts[n.page]?.n} live={counts[n.page]?.live} />
        ))}
      </nav>

      {working.length > 0 && (
        <div className="mt-4 min-h-0 px-2">
          <div className="px-2 pb-1 text-xs font-medium text-faint">Working now</div>
          <div className="space-y-px">
            {working.map((j) => (
              <a key={j.id} href={hrefOf("jobs", j.id)} title={jobTitle(j)} className="flex h-7 items-center gap-2 rounded-md px-2 text-muted no-underline hover:bg-hover hover:text-ink">
                <AgentIcon agent={jobAgent(j) ?? "agent"} size={14} />
                <span className="flex-1 truncate">{jobTitle(j)}</span>
                <Dot tone="blue" pulse />
              </a>
            ))}
          </div>
        </div>
      )}

      <div className="mt-auto space-y-px border-t border-line p-2">
        <NavLink href={hrefOf("settings")} active={route.page === "settings"} icon={<Settings size={15} />} label="Settings" count={app.sharing.paused ? "Paused" : undefined} />
        <div className="flex items-center gap-1 pt-1">
          <button type="button" onClick={d.shortcuts} className="flex h-7 flex-1 items-center gap-2 rounded-md px-2 text-muted hover:bg-hover hover:text-ink"><HelpCircle size={15} />Keyboard shortcuts</button>
          <IconButton label={dark ? "Switch to light" : "Switch to dark"} onClick={() => setTheme(dark || theme === "dark" ? "light" : "dark")}>{dark ? <Sun size={15} /> : <Moon size={15} />}</IconButton>
        </div>
      </div>
    </aside>
  );
}

function MenuItem({ icon, children, onClick }: { icon: ReactNode; children: ReactNode; onClick: () => void }) {
  return <button type="button" role="menuitem" onClick={onClick} className="flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-left hover:bg-hover"><span className="text-muted">{icon}</span>{children}</button>;
}

