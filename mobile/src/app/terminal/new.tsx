import { router } from "expo-router";
import { useState } from "react";
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { useStore } from "../../store";
import { gb, useTheme } from "../../theme";
import { PHONE_COLS, PHONE_ROWS, PROGRAMS, agentName, scriptFor } from "../../terminals";
import { AgentMark, Button } from "../../ui";

export default function NewTerminal() {
  const t = useTheme();
  const { devices, api, upsertJob } = useStore();
  const online = devices.filter((d) => d.online);
  const [prog, setProg] = useState("claude");
  const [device, setDevice] = useState<string>(online[0]?.info.device_id ?? "");
  const [path, setPath] = useState("");
  const [busy, setBusy] = useState(false);

  const p = PROGRAMS.find((x) => x.id === prog)!;
  const dv = devices.find((d) => d.info.device_id === device);
  const has = (d: (typeof devices)[number]) => !p.agent || d.info.agents.some((a) => a.kind === p.agent);
  const choices = online.filter(has);
  const missing = !!(p.agent && dv && !has(dv));

  const label = { color: t.muted, fontSize: 13, fontWeight: "500" as const, marginBottom: 8 };
  const field = { color: t.text, backgroundColor: t.panel, borderColor: t.border2, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 11, fontSize: 15 } as const;

  const pick = (id: string) => {
    setProg(id);
    const q = PROGRAMS.find((x) => x.id === id)!;
    const ok = (d: (typeof devices)[number]) => !q.agent || d.info.agents.some((a) => a.kind === q.agent);
    const cur = devices.find((d) => d.info.device_id === device);
    if (!cur || !ok(cur)) setDevice(online.find(ok)?.info.device_id ?? device);
  };

  const start = async () => {
    if (!api || !device) return;
    setBusy(true);
    try {
      const job = await api.openTerminal({
        name: p.label,
        script: scriptFor(p, dv),
        device,
        path: path.trim() || undefined,
        mem_mb: p.agent ? 1024 : 256,
        cols: PHONE_COLS,
        rows: PHONE_ROWS,
      });
      upsertJob(job);
      router.dismiss();
      router.push({ pathname: "/job/[id]", params: { id: job.id } });
    } catch (e) {
      Alert.alert("Could not open the terminal", String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: t.bg }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 22 }} keyboardShouldPersistTaps="handled">
        <View>
          <Text style={label}>Program</Text>
          <View style={{ borderRadius: 12, borderWidth: 1, borderColor: t.border, backgroundColor: t.panel, overflow: "hidden" }}>
            {PROGRAMS.map((q, i) => {
              const n = q.agent ? online.filter((d) => d.info.agents.some((a) => a.kind === q.agent)).length : online.length;
              const on = prog === q.id;
              return (
                <Pressable key={q.id} onPress={() => pick(q.id)} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, padding: 12, borderTopWidth: i ? 1 : 0, borderColor: t.border, backgroundColor: pressed ? t.active : on ? t.hover : "transparent" })}>
                  <AgentMark agent={q.agent} size={30} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: t.text, fontSize: 15, fontWeight: "500" }}>{q.label}</Text>
                    <Text style={{ color: t.faint, fontSize: 12 }}>{q.agent ? (n ? `on ${n} device${n === 1 ? "" : "s"}` : "not found") : "any device"}</Text>
                  </View>
                  <View style={{ width: 18, height: 18, borderRadius: 9, borderWidth: 1.5, borderColor: on ? t.accent : t.border2, alignItems: "center", justifyContent: "center" }}>
                    {on ? <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: t.accent }} /> : null}
                  </View>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View>
          <Text style={label}>Device</Text>
          {online.length === 0 ? (
            <Text style={{ color: t.muted }}>No device is online.</Text>
          ) : (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {(choices.length ? choices : online).map((d) => {
                const on = device === d.info.device_id;
                return (
                  <Pressable key={d.info.device_id} onPress={() => setDevice(d.info.device_id)} style={{ paddingHorizontal: 12, height: 34, borderRadius: 17, justifyContent: "center", backgroundColor: on ? t.primaryBg : t.btnBg }}>
                    <Text style={{ color: on ? t.primaryText : t.text2, fontWeight: "500" }}>{d.info.name} · {gb(d.schedulable_mb)}</Text>
                  </Pressable>
                );
              })}
            </View>
          )}
          {p.agent && choices.length === 0 && online.length > 0 ? (
            <Text style={{ color: t.amber, fontSize: 12.5, marginTop: 8 }}>{agentName(p.agent)} was not found on any online device.</Text>
          ) : null}
          {missing ? (
            <Text style={{ color: t.amber, fontSize: 12.5, marginTop: 8 }}>{agentName(p.agent!)} was not found on {dv!.info.name}. Mitochondria will try {`"${p.agent}"`} from its PATH.</Text>
          ) : null}
        </View>

        <View>
          <Text style={label}>Folder (optional)</Text>
          <TextInput style={field} autoCapitalize="none" autoCorrect={false} placeholder={dv?.info.platform === "windows" ? "D:\\projects\\app" : "~/projects/app"} placeholderTextColor={t.faint} value={path} onChangeText={setPath} />
          <Text style={{ color: t.faint, fontSize: 12, marginTop: 6 }}>Leave empty for a fresh, empty folder.</Text>
        </View>

        <View style={{ flexDirection: "row" }}>
          <Button title={busy ? "Opening" : "Open terminal"} kind="primary" onPress={start} disabled={busy || !device || online.length === 0} />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
