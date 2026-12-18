import {
  ChevronsUpDown, Cpu, HelpCircle, Home, Layers, ListChecks, LogOut, Moon, PanelLeft, Plus, Settings, SquareTerminal, Smartphone, Sun, Timer, Workflow,
} from "lucide-react";
import { createContext, Fragment, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { isRunning, jobTitle, stripScheme, jobAgent } from "../lib/format";
import { hrefOf, navigate, type Page, type Route } from "../lib/router";
import { useStore } from "../lib/store";
import { useTheme } from "../lib/theme";
import { AgentIcon } from "./AgentIcon";
import { useDialogs } from "./dialogs";
import { Avatar, Button, Dot, IconButton } from "./ui";
import { DotField } from "./DotField";
import { QuickOpenBar } from "./CommandPalette";
import { PlatformIcon } from "./PlatformIcon";

// ----- sidebar visibility --------------------------------------------------------

const Layout = createContext<{ sidebar: boolean; toggle: () => void }>({ sidebar: true, toggle: () => {} });
export const useLayout = () => useContext(Layout);

export function LayoutProvider({ children }: { children: ReactNode }) {
  const [sidebar, setSidebar] = useState(() => localStorage.getItem("mito.sidebar") !== "off");
  const toggle = () => setSidebar((v) => { localStorage.setItem("mito.sidebar", v ? "off" : "on"); return !v; });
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
    <header className="drag flex h-[52px] shrink-0 items-center gap-2 g-rule pl-4" style={{ paddingRight: "var(--win-controls, 16px)", ...(sidebar ? {} : { paddingLeft: "var(--mac-inset, 16px)" }) }}>
      {!sidebar && <IconButton label="Show sidebar" onClick={toggle} className="no-drag -ml-1"><PanelLeft size={16} /></IconButton>}
      <nav aria-label="Breadcrumb" className="flex min-w-0 shrink items-center gap-1.5 text-base">
        {crumbs.map((c, i) => (
          <Fragment key={i}>
            {i > 0 && <span className="text-faint">/</span>}
            <span className={`truncate ${i === crumbs.length - 1 ? "font-medium" : "text-muted"}`}>{c}</span>
          </Fragment>
        ))}
      </nav>
      <div className="flex min-w-[180px] flex-1 justify-center px-3"><QuickOpenBar /></div>
      <div className="no-drag flex shrink-0 items-center gap-2">{children}</div>
    </header>
  );
}

// ----- sidebar -------------------------------------------------------------------

const NAV: { page: Page; label: string; icon: ReactNode; control?: boolean }[] = [
  { page: "home", label: "Home", icon: <Home size={15} /> },
  { page: "sessions", label: "Sessions", icon: <Layers size={15} />, control: true },
  { page: "terminals", label: "Terminals", icon: <SquareTerminal size={15} />, control: true },
  { page: "jobs", label: "Jobs", icon: <ListChecks size={15} />, control: true },
  { page: "devices", label: "Devices", icon: <Cpu size={15} />, control: true },
  { page: "loom", label: "Loom", icon: <Workflow size={15} />, control: true },
  { page: "schedules", label: "Schedules", icon: <Timer size={15} />, control: true },
];

function NavLink({ href, active, icon, label, count, live }: { href: string; active: boolean; icon: ReactNode; label: string; count?: number | string; live?: boolean }) {
  return (
    <a href={href} aria-current={active ? "page" : undefined}
      className={`mark flex h-8 items-center gap-2.5 rounded-md pl-3 pr-1.5 text-base no-underline transition-colors duration-150 ${active ? "g-active font-medium text-ink" : "text-muted hover:bg-hover hover:text-ink"}`}>
      <span className={active ? "text-ink" : "text-faint"}>{icon}</span>
      <span className="flex-1 truncate">{label}</span>
      {count != null && count !== 0 && <span className={`pill ${live ? "live" : ""}`}>{live && <span className="pulse mr-1 inline-block size-1.5 rounded-full bg-accent" />}{count}</span>}
    </a>
  );
}

function SideLabel({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex h-7 items-center gap-2 pl-3 pr-1.5 text-xs text-faint">
      <span className="shrink-0">{children}</span><span className="dot-rule" />{action}
    </div>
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
  const liveSessions = sessions.filter((s) => s.state === "running").length;
  const counts: Partial<Record<Page, { n: number | string; live?: boolean }>> = {
    sessions: liveSessions ? { n: liveSessions, live: true } : { n: sessions.length },
    jobs: running ? { n: running, live: true } : { n: jobs.length },
    devices: { n: online },
    terminals: { n: jobs.filter((j) => j.spec.pty && isRunning(j)).length, live: jobs.some((j) => j.spec.pty && isRunning(j)) },
  };
  const working = jobs.filter((j) => isRunning(j) && j.spec.kind.type === "agent").slice(0, 5);
  const fleet = [...devices].sort((x, y) => Number(y.online) - Number(x.online) || x.info.name.localeCompare(y.info.name)).slice(0, 5);
  const netName = app.mode === "host" ? `${app.name}'s network` : stripScheme(app.url) || "Network";
  const dark = document.documentElement.classList.contains("dark");
  const onStandby = !!store.cluster?.serving_as_standby;
  const health = store.netError ? "red" : onStandby || (app.worker && app.worker.state !== "connected") ? "orange" : "green";

  return (
    <aside className="relative isolate flex h-full w-[256px] shrink-0 flex-col border-r border-line g-sidebar">
      <DotField variant="corner" strength={0.75} className="inset-x-0 bottom-[53px] h-[230px]" />
      <div className="drag flex h-[52px] shrink-0 items-center gap-1 pr-2" style={{ paddingLeft: "var(--mac-inset, 10px)" }}>
        <div ref={wrap} className="no-drag relative min-w-0 flex-1">
          <button type="button" onClick={() => setMenu((v) => !v)} aria-haspopup="menu" aria-expanded={menu}
            className="flex h-10 w-full items-center gap-2.5 rounded-lg px-1.5 text-left transition-colors hover:bg-hover">
            <span className="relative"><Avatar name={netName} size={26} /><span className="absolute -bottom-1 -right-1 flex rounded-full p-[2.5px]" style={{ background: "var(--sidebar)" }}><Dot tone={health} /></span></span>
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block truncate text-base font-semibold">{netName}</span>
              <span className="block truncate text-xs text-faint">{app.mode === "host" ? "Hosted here" : "Joined"} · {app.machine.hostname}</span>
            </span>
            <ChevronsUpDown size={13} className="text-faint" />
          </button>
          {menu && (
            <div role="menu" className="fade-in absolute left-0 top-11 z-40 w-[240px] rounded-lg g-overlay p-1 shadow-[var(--shadow)]">
              <div className="px-2.5 py-2">
                <div className="flex items-center gap-1.5 text-sm font-medium">
                  <Dot tone={health} />
                  {store.netError ? "Can't reach the coordinator" : onStandby ? "Running on the standby" : app.mode === "host" ? "Hosting" : "Joined"}
                </div>
                {onStandby && !store.netError && <p className="mt-1 text-xs text-muted">The main machine is away. Work carries on here, and goes back when it returns.</p>}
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

      {app.can_control && (
        <div className="px-2.5 pb-2 pt-1">
          <Button variant="primary" className="h-8 w-full justify-start" onClick={() => d.newSession()}><Plus size={14} />New session<span className="ml-auto text-[11px] opacity-60">N</span></Button>
        </div>
      )}

      <nav className="space-y-0.5 px-2.5" aria-label="Pages">
        {NAV.filter((n) => !n.control || app.can_control).map((n) => (
          <NavLink key={n.page} href={hrefOf(n.page)} active={route.page === n.page} icon={n.icon} label={n.label} count={counts[n.page]?.n} live={counts[n.page]?.live} />
        ))}
      </nav>

      <div className="mt-5 min-h-0 flex-1 space-y-4 overflow-auto px-2.5 pb-3">
        {working.length > 0 && (
          <section>
            <SideLabel>Working now</SideLabel>
            <div className="space-y-0.5">
              {working.map((j) => (
                <a key={j.id} href={hrefOf("jobs", j.id)} title={jobTitle(j)} data-selected={route.id === j.id}
                  className="mark flex h-8 items-center gap-2.5 rounded-md pl-3 pr-2 text-muted no-underline transition-colors hover:bg-hover hover:text-ink">
                  <AgentIcon agent={jobAgent(j) ?? "agent"} size={14} />
                  <span className="flex-1 truncate">{jobTitle(j)}</span>
                  <span className="pulse size-1.5 rounded-full bg-accent" />
                </a>
              ))}
            </div>
          </section>
        )}
        {app.can_control && fleet.length > 0 && (
          <section>
            <SideLabel action={<a href={hrefOf("devices")} className="text-faint no-underline hover:text-ink">All</a>}>Devices</SideLabel>
            <div className="space-y-0.5">
              {fleet.map((dv) => {
                const r = dv.resources;
                const used = r.mem_total_mb ? 1 - r.mem_available_mb / r.mem_total_mb : 0;
                return (
                  <a key={dv.info.device_id} href={hrefOf("devices", dv.info.device_id)} title={dv.online ? `${dv.info.name}: ${Math.round(used * 100)}% memory in use` : `${dv.info.name} is offline`}
                    className={`flex h-8 items-center gap-2.5 rounded-md pl-3 pr-2 no-underline transition-colors hover:bg-hover ${dv.online ? "text-muted hover:text-ink" : "text-faint"}`}>
                    <span className={dv.online ? "" : "opacity-40 grayscale"}><PlatformIcon platform={dv.info.platform} size={14} /></span>
                    <span className="flex-1 truncate">{dv.info.name}</span>
                    {dv.online
                      ? <span className="h-1 w-9 overflow-hidden rounded-full bg-chip"><i className="block h-full rounded-full g-fill" style={{ width: `${Math.max(6, used * 100)}%` }} /></span>
                      : <span className="text-[11px]">offline</span>}
                  </a>
                );
              })}
            </div>
          </section>
        )}
      </div>

      <div className="flex items-center gap-1 border-t border-line p-2.5">
        <a href={hrefOf("settings")} aria-current={route.page === "settings" ? "page" : undefined}
          className={`mark flex h-8 flex-1 items-center gap-2.5 rounded-md pl-3 pr-2 no-underline transition-colors ${route.page === "settings" ? "g-active font-medium text-ink" : "text-muted hover:bg-hover hover:text-ink"}`}>
          <Settings size={15} /><span className="flex-1">Settings</span>{app.sharing.paused && <span className="pill live">Paused</span>}
        </a>
        <IconButton label="Keyboard shortcuts (?)" onClick={d.shortcuts}><HelpCircle size={15} /></IconButton>
        <IconButton label={dark ? "Switch to light" : "Switch to dark"} onClick={() => setTheme(dark || theme === "dark" ? "light" : "dark")}>{dark ? <Sun size={15} /> : <Moon size={15} />}</IconButton>
      </div>
    </aside>
  );
}

function MenuItem({ icon, children, onClick }: { icon: ReactNode; children: ReactNode; onClick: () => void }) {
  return <button type="button" role="menuitem" onClick={onClick} className="flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-left hover:bg-hover"><span className="text-muted">{icon}</span>{children}</button>;
}

