// Setting this phone up: Ubuntu, then coding agents, one after another. It
// lives above the screens, so an install carries on (and still shows) when
// you leave the welcome or This phone, and picks up again after a restart.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { BoxState } from "../modules/mito-worker";
import { agentOption, installScript, type AgentKind } from "./agents";
import type { Session } from "./api";
import { kvGet, kvSet } from "./kv";
import { active, begin, nextStep, patch, pending, resume, type Item, type Kind } from "./setupQueue";
import { useStore } from "./store";
import { isTerminal, type DeviceView } from "./types";
import { MitoWorker } from "./worker";

const KEY = "mito-setup-queue";
const ANSI = /\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07]*\x07|\r/g;
const linesOf = (text: string) => text.replace(ANSI, "").split("\n").map((l) => l.trimEnd()).filter(Boolean);
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

interface Setup {
  /** What was under way last time has been read back. */
  ready: boolean;
  queue: Item[];
  box: BoxState | null;
  /** This phone, as the network sees it. */
  me: DeviceView | undefined;
  /** Agents this phone has, and those of them not signed in. */
  have: Set<string>;
  signedOut: Set<string>;
  /** Install these, and Ubuntu first if it isn't there. */
  install: (agents: AgentKind[]) => void;
  stop: (kind: Kind) => void;
}

const Ctx = createContext<Setup | null>(null);

export function useSetup(): Setup {
  const s = useContext(Ctx);
  if (!s) throw new Error("useSetup outside SetupProvider");
  return s;
}

/** This build and this pairing let the phone run Ubuntu and agents. */
export function canSetUp(session: Session | null): boolean {
  return !!session?.workerToken && !!MitoWorker?.isSupported() && MitoWorker.boxState().supported;
}

export function SetupProvider({ children }: { children: ReactNode }) {
  const { ready, session, api, devices, jobs } = useStore();
  const [queue, setQueue] = useState<Item[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [box, setBox] = useState<BoxState | null>(() => MitoWorker?.boxState() ?? null);
  const [idlePolls, setIdlePolls] = useState(0);

  const name = useMemo(() => MitoWorker?.deviceName(), []);
  const me = useMemo(() => devices.find((d) => d.info.platform === "android" && d.info.name === name), [devices, name]);
  const agentKinds = me?.info.agents.map((a) => a.kind).join(",") ?? "";
  const have = useMemo(() => new Set(agentKinds.split(",").filter(Boolean)), [agentKinds]);
  const outKinds = (me?.resources.signed_out ?? []).join(",");
  const signedOut = useMemo(() => new Set(outKinds.split(",").filter(Boolean)), [outKinds]);
  const boxReady = !!box?.installed && !!me?.online && me.info.backends.includes("linuxbox");

  // What was under way when the app was last closed.
  useEffect(() => {
    kvGet(KEY).catch(() => null).then((raw) => {
      if (MitoWorker) setQueue((q) => (q.length ? q : resume(raw)));
      setLoaded(true);
    });
  }, []);
  const left = JSON.stringify(pending(queue));
  useEffect(() => { if (loaded) kvSet(KEY, left).catch(() => {}); }, [loaded, left]);

  // Disconnected: nothing left to set up here.
  const signedOutOfNetwork = ready && loaded && !session;
  useEffect(() => { if (signedOutOfNetwork) void Promise.resolve().then(() => setQueue([])); }, [signedOutOfNetwork]);

  const working = !!session && queue.some(active);
  useEffect(() => {
    if (!working) return;
    const look = () => {
      const b = MitoWorker?.boxState() ?? null;
      setBox(b);
      setIdlePolls((n) => (b && !b.installed && b.phase === "idle" ? n + 1 : 0));
    };
    const first = setTimeout(look, 0);
    const id = setInterval(look, 700);
    return () => { clearTimeout(first); clearInterval(id); };
  }, [working]);

  const submit = useCallback(async (kind: AgentKind) => {
    const opt = agentOption(kind);
    if (!api || !me || !opt) return;
    const title = `Install ${opt.title}`;
    try {
      // The app may have been closed while this very install ran: follow it rather than start another.
      const same = jobs.find((j) => j.spec.name === title && !isTerminal(j.state) && (j.device_id ?? j.spec.placement?.device) === me.info.device_id);
      const job = same ?? (await api.submit({
        name: title,
        kind: { type: "shell", script: installScript(kind) },
        backend: "linuxbox",
        workspace: { type: "isolated" },
        resources: { mem_mb: opt.installMb, cpu: 1 },
        limits: { timeout_secs: 45 * 60 },
        placement: { device: me.info.device_id },
      }));
      setQueue((q) => patch(q, kind, { phase: "running", jobId: job.id }));
    } catch (e) {
      setQueue((q) => patch(q, kind, { phase: "failed", error: message(e) }));
    }
  }, [api, me, jobs]);

  const step = useMemo(
    () => (working && box ? nextStep(queue, { boxInstalled: box.installed, boxPhase: box.phase, boxError: box.error, boxIdlePolls: idlePolls, boxReady, have }) : null),
    [working, queue, box, idlePolls, boxReady, have],
  );
  const submitting = useRef<string | null>(null);
  useEffect(() => {
    if (!step) return;
    void Promise.resolve().then(() => {
      if (step.do === "startBox") {
        const phase = MitoWorker?.boxState().phase;
        // Already on its way (started from This phone, or before a restart): just follow it.
        if (phase !== "downloading" && phase !== "verifying" && phase !== "unpacking") MitoWorker?.boxInstall();
        setIdlePolls(0);
        setBox(MitoWorker?.boxState() ?? null); // the last try's error is gone now
        setQueue((q) => patch(q, "box", { phase: "running" }));
      } else if (step.do === "submit") {
        if (submitting.current === step.kind) return;
        submitting.current = step.kind;
        setQueue((q) => patch(q, step.kind, { phase: "submitting" }));
        void submit(step.kind).finally(() => { submitting.current = null; });
      } else if (step.do === "done") {
        setQueue((q) => patch(q, step.kind, { phase: "done" }));
      } else {
        setQueue((q) => patch(q, step.kind, { phase: "failed", error: step.error }));
      }
    });
  }, [step, submit]);

  // Follow the running install: its state and what it prints.
  const running = queue.find((i) => i.phase === "running" && i.jobId);
  const kind = running?.kind;
  const jobId = running?.jobId;
  useEffect(() => {
    if (!api || !jobId || !kind) return;
    let over = false;
    let text = "";
    let after: number | undefined;
    const tick = async () => {
      try {
        const [job, chunks] = await Promise.all([api.job(jobId), api.logs(jobId, after)]);
        if (over) return;
        for (const c of chunks) {
          if (after !== undefined && c.seq <= after) continue; // a slow poll overlapping this one
          text += c.data;
          after = c.seq;
        }
        const all = linesOf(text);
        const now: Partial<Item> = { lines: all.slice(-6), steps: all.filter((l) => l.startsWith("== ")).length, why: job.state === "queued" ? job.pending_reason : undefined };
        if (job.state === "succeeded") now.phase = "done";
        else if (isTerminal(job.state)) Object.assign(now, { phase: "failed", error: job.error ?? `It stopped (${job.state.replace("_", " ")}).` });
        setQueue((q) => patch(q, kind, now));
      } catch {
        // A missed look; the next one catches up.
      }
    };
    void tick();
    const id = setInterval(tick, 1500);
    return () => { over = true; clearInterval(id); };
  }, [api, jobId, kind]);

  const install = useCallback((agents: AgentKind[]) => {
    const b = MitoWorker?.boxState() ?? null;
    setBox(b);
    if (b) setQueue((q) => begin(q, agents, b.installed));
  }, []);

  const stop = useCallback((k: Kind) => {
    if (k === "box") return MitoWorker?.boxCancel();
    const id = queue.find((i) => i.kind === k)?.jobId;
    if (api && id) api.cancel(id).catch(() => {});
  }, [api, queue]);

  const value = useMemo(() => ({ ready: loaded, queue, box, me, have, signedOut, install, stop }), [loaded, queue, box, me, have, signedOut, install, stop]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** One line on where an install is. */
export function statusLine(i: Item, queue: Item[], me: DeviceView | undefined, box?: BoxState | null): string {
  if (i.kind === "box" && i.phase === "running") {
    const mb = (n: number) => Math.round(n / 1048576);
    if (box?.phase === "downloading") return `Downloading ${mb(box.bytesDone)}${box.bytesTotal ? ` of ${mb(box.bytesTotal)}` : ""} MB`;
    if (box?.phase === "verifying") return "Checking the download";
    if (box?.phase === "unpacking") return `Unpacking${box.files ? ` · ${box.files} files` : ""}`;
    return "Starting…";
  }
  switch (i.phase) {
    case "waiting": {
      const first = queue.find(active);
      if (first && first.kind !== i.kind) return first.kind === "box" ? "After Ubuntu" : `After ${agentOption(first.kind)?.title}`;
      return i.kind === "box" ? "Starting…" : me?.online ? "Getting Ubuntu ready for it…" : "Connecting this phone to your network…";
    }
    case "submitting":
      return "Starting…";
    case "running":
      return i.why ? `Waiting: ${i.why}` : "Installing… (a few minutes)";
    case "done":
      return "Installed";
    case "failed":
      return "Didn't finish";
  }
}
