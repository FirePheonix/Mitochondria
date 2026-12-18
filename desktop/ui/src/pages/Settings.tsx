import { Bot, Cpu, HardDrive, Laptop, LogOut, MemoryStick, Moon, Pause, Play, RotateCw, Sun, Monitor, Terminal, Smartphone } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { account as accountApi, app as appApi, devices as devApi, type Account } from "../lib/api";
import { gb, stripScheme } from "../lib/format";
import { navigate, type Route } from "../lib/router";
import { useStore } from "../lib/store";
import { useTheme, type ThemePref } from "../lib/theme";
import type { AppState } from "../lib/types";
import { useDialogs } from "../components/dialogs";
import { ShareSlider, StorageCard } from "../components/device";
import { PageHeader } from "../components/layout";
import { MemoryBar, memJobLines } from "../components/MemoryBar";
import { Banner, Button, Card, Dot, Kv, Row, Segmented, Switch } from "../components/ui";

const REPO = "https://github.com/FirePheonix/agent-distib-compute";
const RELEASES = `${REPO}/releases/latest/download`;

type Tab = "account" | "device" | "network" | "appearance";
const TABS: { id: Tab; label: string }[] = [{ id: "account", label: "Account" }, { id: "device", label: "This device" }, { id: "network", label: "Network" }, { id: "appearance", label: "Appearance" }];

export function SettingsPage({ route }: { route: Route }) {
  const tab: Tab = TABS.some((t) => t.id === route.id) ? (route.id as Tab) : "device";
  return (
    <>
      <PageHeader crumbs={["Settings", TABS.find((t) => t.id === tab)!.label]} />
      <div className="flex min-h-0 flex-1">
        <nav aria-label="Settings" className="w-48 shrink-0 space-y-px border-r border-line p-2">
          {TABS.map((t) => (
            <a key={t.id} href={`#/settings/${t.id}`} aria-current={tab === t.id ? "page" : undefined}
              className={`flex h-7 items-center rounded-md px-2 no-underline ${tab === t.id ? "bg-active font-medium" : "text-muted hover:bg-hover hover:text-ink"}`}>{t.label}</a>
          ))}
        </nav>
        <div className="min-w-0 flex-1 overflow-auto"><div className="mx-auto max-w-[720px] space-y-4 p-6">
          {tab === "account" && <AccountTab />}
          {tab === "device" && <DeviceTab />}
          {tab === "network" && <NetworkTab />}
          {tab === "appearance" && <AppearanceTab />}
        </div></div>
      </div>
    </>
  );
}

// ----- this device ------------------------------------------------------------------------

function DeviceTab() {
  const store = useStore();
  const { app, device, myDeviceId, jobs, toast, fail, autostart, setAutostart } = store;
  if (!app) return null;
  const w = app.worker;
  const me = device(myDeviceId);
  const m = app.machine;
  const live = me?.resources.share;
  const s = live ? { ...app.sharing, mem_mb: live.mem_mb ?? null, cpus: live.cpus ?? null, disk_mb: live.disk_mb ?? null } : app.sharing;

  const save = (patch: Partial<AppState["sharing"]>) =>
    appApi.setSharing({ ...app.sharing, ...patch }).then((a) => { store.setApp(a); toast("Sharing updated"); }).catch(fail);
  const togglePause = () => appApi.setSharing({ ...app.sharing, paused: !app.sharing.paused }).then((a) => { store.setApp(a); toast(a.sharing.paused ? "Sharing paused" : "Sharing resumed"); }).catch(fail);

  let title: string, text: string, tone: "green" | "gray" | "violet" | "orange";
  if (!w) { title = "Not sharing"; text = "This computer controls the network but doesn't lend its CPU or memory."; tone = "gray"; }
  else if (app.sharing.paused) { title = "Sharing is paused"; text = "Running jobs finish. Nothing new comes here until you resume."; tone = "violet"; }
  else if (w.state === "connected") { title = "Sharing with your network"; text = `${w.running_jobs} job${w.running_jobs === 1 ? "" : "s"} running here, using ${gb(w.jobs_mem_mb)}.`; tone = "green"; }
  else { title = w.state === "failed" ? "Sharing stopped" : "Connecting"; text = w.error || `The worker is ${w.state}.`; tone = "orange"; }
  const lines = me ? memJobLines(me, jobs) : [];

  return (
    <>
      {app.error && <Banner tone="error">{app.error}</Banner>}
      <Card>
        <Row title={<span className="flex items-center gap-2"><Dot tone={tone} pulse={tone === "green" && !!w?.running_jobs} />{title}</span>} hint={text}>
          {w && <Button variant={app.sharing.paused ? "primary" : "secondary"} onClick={togglePause}>{app.sharing.paused ? <><Play size={13} />Resume sharing</> : <><Pause size={13} />Pause sharing</>}</Button>}
        </Row>
      </Card>
      <Card title="How much to share" hint="Changes reach the network within a few seconds.">
        <ShareSlider label="Memory" icon={<MemoryStick size={14} />} min={512} max={Math.max(1024, m.mem_total_mb)} step={256} value={s.mem_mb} fmt={gb} of={gb(m.mem_total_mb)} disabled={!w}
          hint="Jobs together never use more than this. Mitochondria also keeps some free for you." onCommit={(v) => save({ mem_mb: v })} />
        <ShareSlider label="CPU cores" icon={<Cpu size={14} />} min={1} max={Math.max(1, m.cpu_cores)} step={1} value={s.cpus} fmt={(v) => `${v} core${v === 1 ? "" : "s"}`} of={`${m.cpu_cores} cores`} disabled={!w}
          hint="How many cores Mitochondria's jobs may reserve at once." onCommit={(v) => save({ cpus: v })} />
        <ShareSlider label="Disk" icon={<HardDrive size={14} />} min={1024} max={Math.max(2048, Math.min(m.disk_total_mb, 512 * 1024))} step={1024} value={s.disk_mb} fmt={gb} of={gb(m.disk_total_mb)} disabled={!w}
          hint="Space for job workspaces. Old ones are cleaned up after a day." onCommit={(v) => save({ disk_mb: v })} />
      </Card>
      {me && (
        <Card title="Where memory goes">
          <MemoryBar device={me} jobs={jobs} />
          {lines.length > 0 && <div className="mt-3 space-y-1 text-sm">{lines.map((l) => <div key={l.id} className="flex justify-between gap-3"><b className="font-medium">{l.label}</b><span className="text-faint">{l.line}</span></div>)}</div>}
        </Card>
      )}
      {me?.resources.battery && <Card title="Battery"><p className="text-muted">{Math.round(me.resources.battery.percent)}%{me.resources.battery.charging ? ", charging" : ""}. {me.resources.accepting ? "This device takes new work." : me.resources.not_accepting_reason}</p></Card>}
      {app.is_admin && w?.device_id && <Card title="Storage"><StorageCard deviceId={w.device_id} auto /></Card>}
      <Card>
        <Row title="Start Mitochondria when I sign in" hint="Shares in the background from the tray.">
          <Switch label="Start Mitochondria when I sign in" on={autostart} onChange={(v) => appApi.autostartSet(v).then(setAutostart).catch(fail)} />
        </Row>
      </Card>
    </>
  );
}

// ----- network ------------------------------------------------------------------------------

const ADD_KINDS = [
  { id: "app", label: "Mitochondria app", sub: "laptop or phone", icon: <Laptop size={14} />, body: { role: "client", with_worker: true } },
  { id: "worker", label: "Command-line worker", icon: <Terminal size={14} />, body: { role: "worker" } },
  { id: "phone", label: "Android with Termux", icon: <Smartphone size={14} />, body: { role: "worker" } },
  { id: "controller", label: "Controller only", icon: <Bot size={14} />, body: { role: "client" } },
] as const;
type Kind = (typeof ADD_KINDS)[number]["id"];

function Code({ children }: { children: string }) {
  const { toast, fail } = useStore();
  return (
    <button type="button" title="Click to copy" onClick={() => navigator.clipboard.writeText(children).then(() => toast("Copied")).catch(fail)}
      className="block w-full break-all rounded-md border border-line bg-raised p-2.5 text-left font-mono text-xs hover:border-line-strong">{children}</button>
  );
}

function NetworkTab() {
  const store = useStore();
  const { app, device, myDeviceId, toast, fail } = store;
  const dlg = useDialogs();
  const [kind, setKind] = useState<Kind>("app");
  const [code, setCode] = useState<{ code: string; expires_ms: number; kind: Kind } | null>(null);
  if (!app) return null;
  const addr = (app.mode === "host" ? app.lan_address : stripScheme(app.url)) ?? "";
  const c = code && code.kind === kind && code.expires_ms > Date.now() ? code : null;
  const open = (url: string) => appApi.openUrl(url).catch(() => toast(url));
  const getCode = () => devApi.pairCode(ADD_KINDS.find((k) => k.id === kind)!.body).then((r) => setCode({ ...r, kind })).catch(fail);
  const w = app.worker;
  void device; void myDeviceId;

  const how: Record<Kind, ReactNode> = {
    app: <><p className="text-muted">On the other computer, open Mitochondria and choose Join a network. On an Android phone, install the <button type="button" className="underline" onClick={() => open(`${REPO}/releases/latest`)}>Mitochondria app</button>. Then enter:</p>
      <Kv rows={[["Address", <span className="font-mono">{addr}</span>], ["Code", <span className="font-mono">{c?.code}</span>]]} />
      <p className="text-xs text-faint">It shares its CPU and memory (on a phone, once you turn on Share this phone) and can run jobs. It can't add or remove devices.</p></>,
    worker: <><p className="text-muted">On the new computer, unpack the <button type="button" className="underline" onClick={() => open(`${REPO}/releases/latest`)}>command-line download</button> for its system, then run:</p>
      <Code>{`mito-worker --coordinator ${addr} --pair ${c?.code}`}</Code><p className="text-xs text-faint">On the same Wi-Fi you can leave out --coordinator.</p></>,
    phone: <><p className="text-muted">Install Termux from F-Droid on the phone, open it, and paste this. It downloads the latest Mitochondria for Android and pairs it:</p>
      <Code>{`pkg install -y curl && curl -fsSL ${RELEASES}/mito-android-arm64.tar.gz | tar xz && cd mito-android-arm64 && bash packaging/termux/install.sh --binary ./mito-worker --coordinator ${addr} --pair ${c?.code}`}</Code>
      <p className="text-xs text-faint">Click the command to copy it. Afterwards set Termux's battery use to Unrestricted. Below 30% and not charging, the phone takes no new work.</p></>,
    controller: <><p className="text-muted">For the Mitochondria phone app, or the command line on another machine:</p><Code>{`mito pair --url http://${addr} ${c?.code}`}</Code>
      <p className="text-xs text-faint">A controller runs and watches jobs but lends no compute.</p></>,
  };

  return (
    <>
      <Card title="Network">
        <Kv rows={[
          ["Role", `${app.mode === "host" ? "Hosting the network" : "Joined a network"}${app.is_admin ? ", admin" : app.can_control ? ", can run jobs" : ", shares only"}`],
          [app.mode === "host" ? "Others join at" : "Coordinator", <span className="font-mono">{addr || "-"}</span>],
          ["Worker", w ? w.state : "off"],
          ["Device ID", <span className="font-mono">{w?.device_id ?? "-"}</span>],
          ["Version", app.version],
        ]} />
      </Card>
      {app.is_admin ? (
        <Card title="Add a device" hint="Codes work once, for ten minutes.">
          <div className="mb-4 flex flex-wrap gap-1.5">
            <Segmented value={kind} onChange={setKind} options={ADD_KINDS.map((k) => ({ id: k.id, label: <>{k.icon}{k.label}</> }))} />
          </div>
          {c ? (
            <div className="space-y-3">
              <div className="rounded-lg border border-line bg-raised py-5 text-center">
                <div className="font-mono text-3xl font-semibold tracking-[0.2em]">{c.code.slice(0, 3)} {c.code.slice(3)}</div>
                <div className="mt-1 text-xs text-faint">Valid until {new Date(c.expires_ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</div>
              </div>
              {how[kind]}
              <Button onClick={getCode}><RotateCw size={13} />New code</Button>
            </div>
          ) : (
            <div className="flex flex-col items-start gap-3"><p className="text-muted">Get a one-time code, then enter it on the new device.</p><Button variant="primary" onClick={getCode}>Get a code</Button></div>
          )}
          <ul className="mt-5 space-y-1.5 border-t border-line pt-4 text-xs text-muted">
            <li>The new device must reach <span className="font-mono">{addr}</span>: the same Wi-Fi, or a Tailscale address.</li>
            <li>If Windows asks whether Mitochondria may use the network, allow it on private networks.</li>
            <li>New devices show up under Devices within a few seconds.</li>
          </ul>
        </Card>
      ) : <Card title="Add a device"><p className="text-muted">Only an admin can add devices.</p></Card>}
      <Card>
        <Row title="Leave this network" hint="Stops sharing and forgets the network.">
          <Button variant="danger" onClick={() => dlg.confirm({
            title: "Leave this network?",
            text: app.mode === "host" ? "This computer stops hosting. Other devices lose their connection until you start it again. Job history is kept." : "This computer stops sharing and forgets the network. You can join again with a new code.",
            ok: "Leave",
            onOk: async () => { store.setApp(await appApi.leave()); navigate("home"); },
          })}><LogOut size={13} />Leave</Button>
        </Row>
      </Card>
    </>
  );
}

// ----- account ---------------------------------------------------------------------------

function AccountTab() {
  const [acct, setAcct] = useState<Account | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { accountApi.get().then(setAcct).catch(() => setAcct(null)); }, []);

  const signIn = async () => {
    setBusy(true); setErr(null);
    try { await accountApi.signIn(); setAcct(await accountApi.get()); }
    catch (e) { setErr(String(e)); }
    finally { setBusy(false); }
  };
  const signOut = async () => { await accountApi.signOut().catch(() => {}); setAcct(null); };

  if (acct === undefined) return <Card title="Account"><p className="text-muted">Loading…</p></Card>;
  if (!acct) {
    return (
      <Card title="Account" hint="One account for the desktop app, your phone and the web.">
        <p className="text-muted">Sign in to add your own devices without codes and to see your networks from anywhere. Your browser opens to sign in with Google, then brings you back here.</p>
        {err && <p className="mt-3 text-[12.5px] text-bad">{err}</p>}
        <div className="mt-4">
          <Button variant="primary" onClick={signIn} disabled={busy}>
            <svg viewBox="0 0 48 48" width="15" height="15" aria-hidden><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
            {busy ? "Waiting for your browser…" : "Sign in with Google"}
          </Button>
        </div>
      </Card>
    );
  }
  const u = acct.user;
  return (
    <Card title="Account">
      <div className="flex items-center gap-3">
        {u.picture ? <img src={u.picture} alt="" width={36} height={36} referrerPolicy="no-referrer" className="size-9 rounded-full" />
          : <span className="grid size-9 place-items-center rounded-full bg-chip font-semibold">{u.name[0]}</span>}
        <div className="min-w-0">
          <div className="truncate font-medium">{u.name}</div>
          <div className="truncate text-muted">{u.email}</div>
        </div>
        <Button className="ml-auto" onClick={signOut}><LogOut size={13} />Sign out</Button>
      </div>
      <p className="mt-3 text-[12px] text-faint">Signed in on this computer until {new Date(acct.expires_at).toLocaleDateString()}. Mitochondria keeps the sign-in in your system keychain.</p>
    </Card>
  );
}

function AppearanceTab() {
  const [theme, setTheme] = useTheme();
  return (
    <Card title="Theme" hint="System follows your operating system.">
      <Segmented<ThemePref> value={theme} onChange={setTheme} options={[
        { id: "system", label: <><Monitor size={13} />System</> }, { id: "light", label: <><Sun size={13} />Light</> }, { id: "dark", label: <><Moon size={13} />Dark</> },
      ]} />
    </Card>
  );
}
