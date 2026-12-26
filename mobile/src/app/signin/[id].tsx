// Signing an agent in on another device, from the phone. The agent's own
// login runs in a private terminal on that device: its output isn't stored
// anywhere, the link it prints opens on this phone, and the login it saves
// stays in the device's files. The screen explains that first, can show it
// (See more), then hosts the terminal until the device reports it's in.
// The same flow as the desktop's (desktop/ui/src/components/SignIn.tsx).
import { Stack, router, useLocalSearchParams } from "expo-router";
import { ChevronDown, ExternalLink, Lock, ShieldCheck } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Linking, Pressable, ScrollView, StyleSheet, Text, View, type TextInputInstance } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SignInScene } from "../../iso/signin";
import { Pixel } from "../../Pixel";
import { useKeyboardHeight } from "../../keyboard";
import { ThreadLog } from "../../shared";
import { deviceCode, needsSignIn, signInLink, signInScript } from "../../signin";
import { useStore } from "../../store";
import { TerminalInput } from "../../terminalInput";
import { agentName, isDone, PHONE_COLS, PHONE_ROWS } from "../../terminals";
import { TerminalView } from "../../transcript";
import { mono, useTheme } from "../../theme";
import type { Job } from "../../types";
import { Button } from "../../ui";

/** What to expect while an agent's sign-in starts, by agent. */
const STARTING: Record<string, (who: string, name: string) => string> = {
  claude: (who, name) => `${who} is starting on ${name}. If it asks how to sign in, choose your Claude account.`,
  codex: (who, name) => `${who} is asking OpenAI for a one-time code on ${name}.`,
  gemini: (who, name) => `${who} is starting on ${name}. If it asks how to sign in, choose Login with Google.`,
  opencode: (who, name) => `${who} is starting on ${name}. Pick the provider to sign in to, then follow its steps.`,
};

const SAFE_LINE = "Your login is created on this device and stays there. This terminal isn't recorded.";

type Phase = "intro" | "terminal";

export default function SignIn() {
  const { id, agent = "claude" } = useLocalSearchParams<{ id: string; agent?: string }>();
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  const field = useRef<TextInputInstance>(null);
  const { devices, api, refresh } = useStore();
  const dv = devices.find((d) => d.info.device_id === id);
  const name = dv?.info.name ?? "this device";
  const who = agentName(agent);
  const [phase, setPhase] = useState<Phase>("intro");
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  // `job` is as it was when submitted (queued); this is what it is now.
  const [running, setRunning] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [ended, setEnded] = useState(false);
  const [log, setLog] = useState<{ log: ThreadLog; ver: number } | null>(null);
  const signedIn = phase === "terminal" && !!dv && dv.online && !needsSignIn(dv, agent);
  const jobRef = useRef<Job | null>(null);
  useEffect(() => { jobRef.current = job; }, [job]);

  const start = async () => {
    if (!api) return;
    setBusy(true);
    setError(null);
    try {
      const j = await api.openTerminal({
        name: `Sign in ${who}`, script: signInScript(agent, dv), device: id, mem_mb: 512, cols: PHONE_COLS, rows: PHONE_ROWS, private: true,
      });
      setJob(j);
      setRunning(j.state === "running");
      setEnded(false);
      setLink(null);
      setCode(null);
      setLog(null);
      setPhase("terminal");
      void refresh().catch(() => {});
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  // A private terminal's output isn't on the live event stream: read it by
  // polling, watching for the sign-in link and for the terminal ending.
  useEffect(() => {
    if (!api || !job || signedIn) return;
    let stop = false;
    const tl = new ThreadLog();
    let raw = "";
    let after: number | undefined;
    const tick = async () => {
      try {
        const [chunks, now] = await Promise.all([api.logs(job.id, after), api.job(job.id)]);
        if (stop) return;
        for (const c of chunks) { tl.ingest(c); raw += c.data; after = c.seq; }
        if (chunks.length) setLog({ log: tl, ver: tl.ver });
        const l = signInLink(raw);
        if (l) setLink(l);
        setCode(deviceCode(raw));
        setRunning(now.state === "running");
        if (isDone(now)) { setEnded(true); void refresh().catch(() => {}); }
      } catch { /* try again next tick */ }
    };
    void tick();
    const timer = setInterval(tick, 1200);
    return () => { stop = true; clearInterval(timer); };
  }, [api, job, signedIn, refresh]);

  // Leaving before it's done stops the terminal; nothing stays open on the device.
  useEffect(() => () => {
    const j = jobRef.current;
    if (j && api) api.cancel(j.id).catch(() => {});
  }, [api]);

  const title = signedIn ? "Signed in" : `Sign ${who} in`;

  if (signedIn) {
    return (
      <View style={[st.center, { backgroundColor: t.bg, paddingBottom: insets.bottom + 20 }]}>
        <Stack.Screen options={{ title }} />
        <Pixel name="cell" height={48} />
        <Text style={{ color: t.text, fontSize: 18, fontWeight: "700", marginTop: 14 }}>Signed in on {name}</Text>
        <Text style={{ color: t.muted, fontSize: 14, lineHeight: 20, textAlign: "center", maxWidth: 320, marginTop: 6 }}>
          {who} jobs can run there now. The login lives in {name}&apos;s own files; sign out there to remove it.
        </Text>
        <View style={{ flexDirection: "row", marginTop: 22, width: 200 }}>
          <Button title="Done" kind="primary" onPress={() => router.back()} />
        </View>
      </View>
    );
  }

  if (phase === "terminal" && job) {
    return (
      <View style={{ flex: 1, backgroundColor: t.bg, paddingBottom: keyboard }}>
        <Stack.Screen options={{ title }} />
        <View style={[st.bar, { borderColor: t.border, backgroundColor: t.panel }]}>
          <Lock size={13} color={t.muted} />
          <Text style={{ color: t.muted, fontSize: 12, flex: 1 }} numberOfLines={1}>Private terminal on {name} · not recorded</Text>
          {link ? (
            <Pressable onPress={() => Linking.openURL(link)} style={[st.open, { backgroundColor: t.primaryBg }]} accessibilityRole="link">
              <ExternalLink size={13} color={t.primaryText} />
              <Text style={{ color: t.primaryText, fontWeight: "600", fontSize: 12.5 }}>Open sign-in page</Text>
            </Pressable>
          ) : null}
        </View>
        {code && !ended ? (
          <View style={[st.code, { borderColor: t.border, backgroundColor: t.panel }]}>
            <Text style={{ color: t.muted, fontSize: 12 }}>Your code</Text>
            <Text selectable style={{ color: t.text, fontSize: 22, fontWeight: "700", letterSpacing: 4, fontFamily: mono }}>{code}</Text>
          </View>
        ) : null}
        <View style={{ flex: 1 }}>
          <TerminalView log={log?.log ?? null} cols={PHONE_COLS} onTap={() => field.current?.focus()} />
        </View>
        <Text style={{ color: t.muted, fontSize: 12.5, lineHeight: 18, paddingHorizontal: 14, paddingVertical: 8 }}>
          {ended ? `The terminal closed before ${who} finished signing in.`
            : code ? "Open the sign-in page, sign in, and enter the code above. Nothing to paste back: this finishes on its own."
            : link ? "Open the sign-in page and approve. The page then shows a code: copy it, come back here, tap Paste below, then Send. The browser doesn't return to the app by itself."
            : STARTING[agent]?.(who, name) ?? `${who} is starting on ${name}.`}
        </Text>
        {ended ? (
          <View style={{ flexDirection: "row", gap: 10, padding: 14, paddingBottom: insets.bottom + 14 }}>
            <Button title="Close" onPress={() => router.back()} />
            <Button title="Try again" kind="primary" onPress={start} disabled={busy} />
          </View>
        ) : api ? (
          <View style={{ paddingBottom: insets.bottom }}>
            <TerminalInput field={field} api={api} jobId={job.id} disabled={!running} placeholder={link && !code ? "Paste the code from the sign-in page" : undefined} />
          </View>
        ) : null}
      </View>
    );
  }

  const stepsText = [
    `A private terminal opens on ${name}, running ${who}.`,
    `${who} shows a sign-in link. Open it on this phone, approve, and paste the code back into the terminal.`,
    `${who} saves the login on ${name}. Jobs can run there straight away.`,
  ];

  return (
    <ScrollView style={{ flex: 1, backgroundColor: t.bg }} contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: insets.bottom + 24 }}>
      <Stack.Screen options={{ title }} />
      <View style={[st.dev, { borderColor: t.border, backgroundColor: t.panel }]}>
        <Pixel name="cell" height={28} />
        <View style={{ flex: 1 }}>
          <Text style={{ color: t.text, fontWeight: "600", fontSize: 15 }}>{name}</Text>
          <Text style={{ color: t.muted, fontSize: 12.5, lineHeight: 17 }}>{who} is installed here but isn&apos;t signed in, so {who} jobs skip this device for now.</Text>
        </View>
      </View>
      <View style={{ gap: 10 }}>
        {stepsText.map((s, i) => (
          <View key={i} style={{ flexDirection: "row", gap: 12 }}>
            <View style={[st.num, { backgroundColor: t.btnBg }]}><Text style={{ color: t.text, fontWeight: "700", fontSize: 12 }}>{i + 1}</Text></View>
            <Text style={{ color: t.text, fontSize: 14, lineHeight: 20, flex: 1 }}>{s}</Text>
          </View>
        ))}
      </View>
      <View style={[st.safe, { borderColor: t.border, backgroundColor: t.panel }]}>
        <ShieldCheck size={18} color={t.green} />
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={{ color: t.text, fontWeight: "600", fontSize: 13.5 }}>{SAFE_LINE}</Text>
          <Text style={{ color: t.muted, fontSize: 12.5, lineHeight: 17 }}>The link and the one-time code pass through memory only. Mitochondria never sees your password, and you can read every line the terminal prints.</Text>
        </View>
      </View>
      <Pressable onPress={() => setMore((v) => !v)} style={{ flexDirection: "row", alignItems: "center", gap: 6 }} accessibilityRole="button" accessibilityState={{ expanded: more }}>
        <ChevronDown size={15} color={t.muted} style={{ transform: [{ rotate: more ? "180deg" : "0deg" }] }} />
        <Text style={{ color: t.muted, fontWeight: "600", fontSize: 13.5 }}>{more ? "Show less" : "See more: how it works"}</Text>
      </Pressable>
      {more ? <View style={[st.dev, { borderColor: t.border, backgroundColor: t.panel, flexDirection: "column", alignItems: "stretch" }]}><SignInScene device={name} /></View> : null}
      {error ? <Text style={{ color: t.red }}>{error}</Text> : null}
      <View style={{ flexDirection: "row", gap: 10 }}>
        <Button title="Not now" onPress={() => router.back()} />
        <Button title={busy ? "Opening…" : "Open sign-in terminal"} kind="primary" onPress={start} disabled={busy || !dv?.online} />
      </View>
    </ScrollView>
  );
}

const st = StyleSheet.create({
  code: { alignItems: "center", gap: 2, margin: 12, marginBottom: 0, paddingVertical: 10, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  bar: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  open: { flexDirection: "row", alignItems: "center", gap: 6, height: 30, paddingHorizontal: 10, borderRadius: 8 },
  dev: { flexDirection: "row", alignItems: "center", gap: 12, borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, padding: 12 },
  num: { width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  safe: { flexDirection: "row", gap: 12, borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, padding: 12 },
});
