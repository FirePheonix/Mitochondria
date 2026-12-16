import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Api, loadSession, saveSession, type Session } from "./api";
import { WeftWorker } from "../modules/weft-worker";
import type { DeviceView, Job, LogChunk } from "./types";

type LogListener = (jobId: string, chunk: LogChunk) => void;

interface Store {
  ready: boolean;
  session: Session | null;
  api: Api | null;
  live: boolean;
  devices: DeviceView[];
  jobs: Job[];
  signIn: (s: Session) => Promise<void>;
  signOut: () => Promise<void>;
  refresh: () => Promise<void>;
  upsertJob: (j: Job) => void;
  upsertDevice: (d: DeviceView) => void;
  onLog: (fn: LogListener) => () => void;
  deviceName: (id?: string) => string;
}

const Ctx = createContext<Store | null>(null);

export function useStore(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error("useStore outside WeftProvider");
  return s;
}

export function WeftProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [live, setLive] = useState(false);
  const [devices, setDevices] = useState<Map<string, DeviceView>>(new Map());
  const [jobs, setJobs] = useState<Map<string, Job>>(new Map());
  const listeners = useRef(new Set<LogListener>());

  const api = useMemo(() => (session ? new Api(session) : null), [session]);

  useEffect(() => {
    loadSession().catch(() => null).then((s) => { setSession(s); setReady(true); });
  }, []);

  const refresh = useCallback(async () => {
    if (!api) return;
    const [d, j] = await Promise.all([api.devices(), api.jobs()]);
    setDevices(new Map(d.map((x) => [x.info.device_id, x])));
    setJobs(new Map(j.map((x) => [x.id, x])));
  }, [api]);

  useEffect(() => {
    if (!api) return;
    refresh().catch(() => {});
    const sub = api.events(
      (e) => {
        if (e.type === "device") setDevices((m) => new Map(m).set(e.device.info.device_id, e.device));
        else if (e.type === "job") setJobs((m) => new Map(m).set(e.job.id, e.job));
        else if (e.type === "log") listeners.current.forEach((fn) => fn(e.job_id, e.chunk));
        else if (e.type === "lagged") refresh().catch(() => {});
      },
      (up) => {
        setLive(up);
        if (up) refresh().catch(() => {});
      },
    );
    return () => sub.close();
  }, [api, refresh]);

  const value: Store = {
    ready,
    session,
    api,
    live,
    devices: [...devices.values()].sort(
      (a, b) => Number(b.online) - Number(a.online) || a.info.name.localeCompare(b.info.name),
    ),
    jobs: [...jobs.values()].sort((a, b) => b.created_ms - a.created_ms),
    signIn: async (s) => { await saveSession(s); setSession(s); },
    signOut: async () => { try { WeftWorker?.forget(); } catch { /* not Android */ } await saveSession(null); setSession(null); setDevices(new Map()); setJobs(new Map()); },
    refresh,
    upsertJob: (j) => setJobs((m) => new Map(m).set(j.id, j)),
    upsertDevice: (d) => setDevices((m) => new Map(m).set(d.info.device_id, d)),
    onLog: (fn) => {
      listeners.current.add(fn);
      return () => { listeners.current.delete(fn); };
    },
    deviceName: (id) => (id ? devices.get(id)?.info.name ?? id : "–"),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
