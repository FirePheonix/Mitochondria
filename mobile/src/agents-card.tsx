// This phone → Agents: install a coding agent into the Linux box (the box
// first, if it isn't there yet), watch it install, then sign it in. Once it's
// in, the rest of the network can send this phone agent jobs.
import { router } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Text, View, type ViewStyle } from "react-native";
import { MitoWorker, type BoxState } from "../modules/mito-worker";
import { AGENT_OPTIONS, installScript, type AgentKind } from "./agents";
import { useStore } from "./store";
import { mono, useTheme } from "./theme";
import { isTerminal, type DeviceView, type Job } from "./types";
import { Button } from "./ui";

type Phase = "box" | "submitting" | "running" | "done" | "failed";
interface Install { kind: AgentKind; phase: Phase; job?: Job; lines: string[]; error?: string }

const ANSI = /\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07]*\x07|\r/g;
const tail = (text: string, n: number) => text.replace(ANSI, "").split("\n").map((l) => l.trimEnd()).filter(Boolean).slice(-n);

export function AgentsCard({ me, box, sharing, card, label }: { me: DeviceView | undefined; box: BoxState | null; sharing: boolean; card: ViewStyle; label: object }) {
  const t = useTheme();
  const { api } = useStore();
  const [raw, setInst] = useState<Install | null>(null);
  // A box that failed to install ends the agent install with it.
  const boxError = box?.error;
  const inst = useMemo<Install | null>(() => (raw?.phase === "box" && boxError ? { ...raw, phase: "failed", error: boxError } : raw), [raw, boxError]);
  const text = useRef("");
  const seq = useRef<number | undefined>(undefined);

  const agentKinds = me?.info.agents.map((a) => a.kind).join(",") ?? "";
  const have = useMemo(() => new Set(agentKinds.split(",").filter(Boolean)), [agentKinds]);
  const signedOut = new Set(me?.resources.signed_out ?? []);
  const boxReady = !!box?.installed && !!me?.online && me.info.backends.includes("linuxbox");

  const submit = useCallback(async (kind: AgentKind) => {
    if (!api || !me) return;
    const opt = AGENT_OPTIONS.find((a) => a.kind === kind)!;
    text.current = "";
    seq.current = undefined;
    setInst({ kind, phase: "submitting", lines: [] });
    try {
      const job = await api.submit({
        name: `Install ${opt.title}`,
        kind: { type: "shell", script: installScript(kind) },
        backend: "linuxbox",
        workspace: { type: "isolated" },
        resources: { mem_mb: opt.installMb, cpu: 1 },
        limits: { timeout_secs: 45 * 60 },
        placement: { device: me.info.device_id },
      });
      setInst({ kind, phase: "running", job, lines: [] });
    } catch (e) {
      setInst({ kind, phase: "failed", lines: [], error: e instanceof Error ? e.message : String(e) });
    }
  }, [api, me]);

  // The box was being installed for an agent: carry on once the phone says it has it.
  const waitingFor = inst?.phase === "box" ? inst.kind : null;
  useEffect(() => {
    if (waitingFor && boxReady) void Promise.resolve().then(() => submit(waitingFor));
  }, [waitingFor, boxReady, submit]);

  // Follow the install job: its state and the last lines it printed.
  const jobId = inst?.phase === "running" ? inst.job?.id : undefined;
  useEffect(() => {
    if (!api || !jobId) return;
    let stop = false;
    const tick = async () => {
      try {
        const [job, chunks] = await Promise.all([api.job(jobId), api.logs(jobId, seq.current)]);
        for (const c of chunks) {
          text.current += c.data;
          seq.current = c.seq;
        }
        if (stop) return;
        const lines = tail(text.current, 6);
        if (job.state === "succeeded") setInst((i) => i && { ...i, phase: "done", job, lines });
        else if (isTerminal(job.state)) setInst((i) => i && { ...i, phase: "failed", job, lines, error: job.error ?? `stopped (${job.state.replace("_", " ")})` });
        else setInst((i) => i && { ...i, job, lines });
      } catch {
        // A missed poll; the next one catches up.
      }
    };
    void tick();
    const id = setInterval(tick, 1500);
    return () => { stop = true; clearInterval(id); };
  }, [api, jobId]);

  // Done once the phone lists the agent (it tells the network within seconds).
  useEffect(() => {
    if (inst?.phase === "done" && have.has(inst.kind)) {
      const id = setTimeout(() => setInst(null), 4000);
      return () => clearTimeout(id);
    }
  }, [inst, have]);

  const install = (kind: AgentKind) => {
    if (boxReady) return void submit(kind);
    setInst({ kind, phase: "box", lines: [] });
    if (!box?.installed && MitoWorker && box?.phase !== "downloading" && box?.phase !== "unpacking" && box?.phase !== "verifying") MitoWorker.boxInstall();
  };
  const busy = !!inst && inst.phase !== "done" && inst.phase !== "failed";

  return (
    <View style={card}>
      <Text style={label}>Agents</Text>
      <Text style={{ color: t.muted, fontSize: 13, lineHeight: 19, marginBottom: 12 }}>
        Install a coding agent on this phone. Your other devices, and the agents running on them, can then send this phone agent jobs like any computer. It runs inside the Linux box, set up for you.
      </Text>
      {!sharing ? <Text style={{ color: t.amber, fontSize: 13, marginBottom: 10 }}>Turn on sharing above to install agents.</Text> : null}
      <View style={{ gap: 10 }}>
        {AGENT_OPTIONS.map((a) => {
          const installed = have.has(a.kind);
          const out = installed && signedOut.has(a.kind);
          const mineNow = inst?.kind === a.kind ? inst : null;
          return (
            <View key={a.kind} style={{ gap: 8 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: t.text, fontSize: 15, fontWeight: "600" }}>{a.title}</Text>
                  <Text style={{ color: out ? t.amber : t.muted, fontSize: 12.5 }}>
                    {installed ? (out ? "Installed · not signed in" : "Installed · ready for jobs") : mineNow ? statusLine(mineNow, me) : "Not installed"}
                  </Text>
                </View>
                {out && me ? (
                  <Button kind="primary" title="Sign in" onPress={() => router.push({ pathname: "/signin/[id]", params: { id: me.info.device_id, agent: a.kind } })} />
                ) : !installed ? (
                  mineNow?.phase === "running" && mineNow.job ? (
                    <Button title="Stop" onPress={() => { if (api && mineNow.job) void api.cancel(mineNow.job.id); }} />
                  ) : (
                    <Button kind="primary" title={mineNow?.phase === "failed" ? "Try again" : "Install"} disabled={!sharing || !me?.online || busy} onPress={() => install(a.kind)} />
                  )
                ) : null}
              </View>
              {mineNow && mineNow.lines.length > 0 && mineNow.phase !== "done" ? (
                <View style={{ backgroundColor: t.bg, borderRadius: 8, padding: 8 }}>
                  {mineNow.lines.map((l, i) => (
                    <Text key={i} numberOfLines={1} style={{ color: t.muted, fontSize: 11.5, fontFamily: mono }}>{l}</Text>
                  ))}
                </View>
              ) : null}
              {mineNow?.phase === "failed" && mineNow.error ? <Text style={{ color: t.red, fontSize: 12.5 }}>{mineNow.error}</Text> : null}
            </View>
          );
        })}
      </View>
    </View>
  );
}

function statusLine(i: Install, me: DeviceView | undefined): string {
  switch (i.phase) {
    case "box":
      return "Setting up the Linux box first…";
    case "submitting":
      return "Starting…";
    case "running":
      if (i.job?.state === "queued") return i.job.pending_reason ? `Waiting: ${i.job.pending_reason}` : "Waiting to start…";
      return "Installing… (a few minutes)";
    case "done":
      return me ? "Installed, telling your network…" : "Installed";
    case "failed":
      return "Install didn't finish";
  }
}
