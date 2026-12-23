import { Cpu, Plus } from "lucide-react";
import { gb } from "../lib/format";
import { hrefOf, navigate, type Route } from "../lib/router";
import { useStore } from "../lib/store";
import { needsSignIn } from "../lib/signin";
import { useDialogs } from "../components/dialogs";
import { DevicePeek, DeviceStatusChip } from "../components/device";
import { AgentIcon } from "../components/AgentIcon";
import { platformIcon } from "../components/jobparts";
import { AgentPrompt } from "../components/AgentPrompt";
import { PageHeader } from "../components/layout";
import { Button, Empty, Meter } from "../components/ui";

export function Devices({ route }: { route: Route }) {
  const { devices, app, myDeviceId } = useStore();
  const dlg = useDialogs();
  if (!app?.can_control) return null;
  return (
    <>
      <PageHeader crumbs={["Devices"]}>
        {app.is_admin && <Button variant="primary" onClick={() => navigate("settings", "network")}><Plus size={13} />Add a device</Button>}
      </PageHeader>
      {route.id && route.full ? <DevicePeek deviceId={route.id} full /> : (
        <div className="flex min-h-0 flex-1">
          <div className="min-w-0 flex-1 overflow-auto">
            {devices.length === 0 ? (
              <Empty icon={<Cpu size={18} />} title="No devices yet">Add your laptop or phone to start sharing work.</Empty>
            ) : (
              <>
                <div className="sticky top-0 z-10 flex h-8 items-center gap-3 border-b border-line g-head px-4 text-xs font-medium text-faint">
                  <span className="min-w-0 flex-1">Device</span><span className="w-28">CPU</span><span className="w-40">Memory</span><span className="hidden w-24 lg:block">Agents</span><span className="w-24 text-right">Status</span>
                </div>
                {devices.map((d) => {
                  const r = d.resources;
                  const used = r.mem_total_mb ? (1 - r.mem_available_mb / r.mem_total_mb) * 100 : 0;
                  return (
                    <a key={d.info.device_id} href={hrefOf("devices", d.info.device_id)} onDoubleClick={() => navigate("devices", d.info.device_id, true)}
                      className={`flex h-12 items-center gap-3 border-b border-line px-4 no-underline hover:bg-hover ${route.id === d.info.device_id ? "bg-active" : ""}`}>
                      <span className="flex min-w-0 flex-1 items-center gap-2.5">
                        <span className="text-muted">{platformIcon(d.info.platform, 16)}</span>
                        <span className="min-w-0"><span className="block truncate text-base font-medium">{d.info.name}</span>
                          <span className="block truncate text-xs text-faint">{d.info.device_id === myDeviceId && <span className="text-muted">This computer · </span>}{d.info.os_version}{r.battery ? `, ${Math.round(r.battery.percent)}%${r.battery.charging ? " charging" : ""}` : ""}</span></span>
                      </span>
                      <span className="w-28 text-xs text-muted">{d.online ? <><span className="tabular-nums">{Math.round(r.cpu_usage)}%</span> of {r.cpu_cores} cores<div className="mt-1"><Meter value={r.cpu_usage} /></div></> : "-"}</span>
                      <span className="w-40 text-xs text-muted">{d.online ? <><span className="tabular-nums">{gb(r.mem_available_mb)}</span> free of {gb(r.mem_total_mb)}<div className="mt-1"><Meter value={used} warn={used > 85} /></div></> : "-"}</span>
                      <span className="hidden w-24 items-center gap-1.5 lg:flex">{needsSignIn(d, "claude")
                        ? <button type="button" className="signin-chip" onClick={(e) => { e.preventDefault(); e.stopPropagation(); dlg.signIn(d.info.device_id, "claude"); }}><AgentIcon agent="claude" size={12} />Sign in</button>
                        : d.info.agents.slice(0, 4).map((a) => <AgentIcon key={a.kind} agent={a.kind} size={15} />)}{d.info.agents.length === 0 && <span className="text-faint">-</span>}</span>
                      <span className="w-24 text-right"><DeviceStatusChip d={d} /></span>
                    </a>
                  );
                })}
                <div className="p-4"><AgentPrompt /></div>
              </>
            )}
          </div>
          {route.id && <DevicePeek key={route.id} deviceId={route.id} full={false} />}
        </div>
      )}
    </>
  );
}
