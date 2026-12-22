import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Api, loadSession, saveSession, type Session } from "./api";
import { MitoWorker } from "../modules/mito-worker";
import type { DeviceView, Job, LogChunk } from "./types";

/** Preview with sample data (development only; see mock.ts). Loaded only then. */
const MOCK = process.env.EXPO_PUBLIC_MOCK === "1";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const mockApi = (): Api => new (require("./mock").MockApi)();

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
  if (!s) throw new Error("useStore outside MitoProvider");
  return s;
}

export function MitoProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [live, setLive] = useState(false);
  const [devices, setDevices] = useState<Map<string, DeviceView>>(new Map());
  const [jobs, setJobs] = useState<Map<string, Job>>(new Map());
  const listeners = useRef(new Set<LogListener>());

  const api = useMemo(() => (session ? (MOCK ? mockApi() : new Api(session)) : null), [session]);

  useEffect(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const load: Promise<Session | null> = MOCK ? Promise.resolve(require("./mock").MOCK_SESSION) : loadSession().catch(() => null);
    load.then((s) => { setSession(s); setReady(true); });
  }, []);

  // Bumped on sign-out and on every new session, so a refresh that was already
  // in flight cannot repopulate state afterwards.
  const generation = useRef(0);
  useEffect(() => { generation.current += 1; }, [api]);

  const refresh = useCallback(async () => {
    if (!api) return;
    const gen = generation.current;
    const [d, j] = await Promise.all([api.devices(), api.jobs()]);
    if (gen !== generation.current) return;
    setDevices(new Map(d.map((x) => [x.info.device_id, x])));
    setJobs(new Map(j.map((x) => [x.id, x])));
  }, [api]);

  useEffect(() => {
    if (!api) return;
    // Deferred so the effect itself sets no state; the socket's first "up" also refreshes.
    const first = setTimeout(() => { refresh().catch(() => {}); }, 0);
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
    return () => { clearTimeout(first); sub.close(); };
  }, [api, refresh]);

  const signIn = useCallback(async (s: Session) => { await saveSession(s); setSession(s); }, []);
  const signOut = useCallback(async () => {
    try { MitoWorker?.forget(); } catch { /* not Android */ }
    generation.current += 1;
    await saveSession(null);
    setSession(null);
    setDevices(new Map());
    setJobs(new Map());
  }, []);
  const upsertJob = useCallback((j: Job) => setJobs((m) => new Map(m).set(j.id, j)), []);
  const upsertDevice = useCallback((d: DeviceView) => setDevices((m) => new Map(m).set(d.info.device_id, d)), []);
  const onLog = useCallback((fn: LogListener) => {
    listeners.current.add(fn);
    return () => { listeners.current.delete(fn); };
  }, []);
  const deviceName = useCallback((id?: string) => (id ? devices.get(id)?.info.name ?? id : "–"), [devices]);
  const deviceList = useMemo(
    () => [...devices.values()].sort((a, b) => Number(b.online) - Number(a.online) || a.info.name.localeCompare(b.info.name)),
    [devices],
  );
  const jobList = useMemo(() => [...jobs.values()].sort((a, b) => b.created_ms - a.created_ms), [jobs]);

  const value = useMemo<Store>(
    () => ({ ready, session, api, live, devices: deviceList, jobs: jobList, signIn, signOut, refresh, upsertJob, upsertDevice, onLog, deviceName }),
    [ready, session, api, live, deviceList, jobList, signIn, signOut, refresh, upsertJob, upsertDevice, onLog, deviceName],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
