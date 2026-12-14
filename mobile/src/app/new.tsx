import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { useStore } from "../store";
import { gb, mono, useTheme } from "../theme";
import type { JobSpec } from "../types";
import { Button, deviceState } from "../ui";

export default function NewJob() {
  const t = useTheme();
  const params = useLocalSearchParams<{ device?: string }>();
  const { devices, api, upsertJob } = useStore();
  const online = devices.filter((d) => deviceState(d) === "online");
  const agents = [...new Set(online.flatMap((d) => d.info.agents.map((a) => a.kind)))].sort();

  const [mode, setMode] = useState<"agent" | "command">(agents.length ? "agent" : "command");
  const [agent, setAgent] = useState(agents[0] ?? "claude");
  const [text, setText] = useState("");
  const [repo, setRepo] = useState("");
  const [device, setDevice] = useState<string | undefined>(params.device);
  const [mem, setMem] = useState("");
  const [busy, setBusy] = useState(false);

  const field = { color: t.text, backgroundColor: t.panel, borderColor: t.border2, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15 } as const;
  const label = { color: t.muted, fontSize: 12, fontWeight: "600" as const, marginBottom: 6 };
  const chip = (on: boolean) => ({
    paddingHorizontal: 12, height: 32, borderRadius: 16, justifyContent: "center" as const,
    backgroundColor: on ? t.primaryBg : t.btnBg,
  });
  const chipText = (on: boolean) => ({ color: on ? t.primaryText : t.text2, fontWeight: "600" as const });

  const submit = async () => {
    if (!api || !text.trim()) return;
    setBusy(true);
    const spec: JobSpec = {
      kind: mode === "agent" ? { type: "agent", agent, prompt: text.trim(), args: [] } : { type: "shell", script: text.trim() },
      resources: { mem_mb: Number(mem) || (mode === "agent" ? 768 : 256), cpu: 1 },
      placement: device ? { device } : {},
      workspace: repo.trim() ? { type: "git", url: repo.trim() } : { type: "isolated" },
      ...(mode === "agent" ? { name: `${agent} agent` } : {}),
    };
    try {
      const job = await api.submit(spec);
      upsertJob(job);
      router.dismiss();
      router.push({ pathname: "/job/[id]", params: { id: job.id } });
    } catch (e) {
      Alert.alert("Could not start the job", String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: t.bg }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 18 }} keyboardShouldPersistTaps="handled">
        <View style={{ flexDirection: "row", gap: 8 }}>
          {(["agent", "command"] as const).map((m) => (
            <Pressable key={m} style={chip(mode === m)} onPress={() => setMode(m)}>
              <Text style={chipText(mode === m)}>{m === "agent" ? "Coding agent" : "Command"}</Text>
            </Pressable>
          ))}
        </View>

        {mode === "agent" && (
          <View>
            <Text style={label}>Agent</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {(agents.length ? agents : ["claude"]).map((a) => (
                <Pressable key={a} style={chip(agent === a)} onPress={() => setAgent(a)}>
                  <Text style={chipText(agent === a)}>{a}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        )}

        <View>
          <Text style={label}>{mode === "agent" ? "Prompt" : "Command"}</Text>
          <TextInput
            style={[field, { minHeight: 110, textAlignVertical: "top", fontFamily: mode === "command" ? mono : undefined }]}
            multiline
            autoFocus
            autoCapitalize={mode === "agent" ? "sentences" : "none"}
            autoCorrect={mode === "agent"}
            placeholder={mode === "agent" ? "Fix the failing tests and explain what was wrong" : "cargo test --release"}
            placeholderTextColor={t.faint}
            value={text}
            onChangeText={setText}
          />
        </View>

        <View>
          <Text style={label}>Git repository (optional)</Text>
          <TextInput style={field} autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder="https://github.com/you/project.git" placeholderTextColor={t.faint} value={repo} onChangeText={setRepo} />
        </View>

        <View>
          <Text style={label}>Device</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <Pressable style={chip(!device)} onPress={() => setDevice(undefined)}>
              <Text style={chipText(!device)}>Automatic</Text>
            </Pressable>
            {online.map((d) => (
              <Pressable key={d.info.device_id} style={chip(device === d.info.device_id)} onPress={() => setDevice(d.info.device_id)}>
                <Text style={chipText(device === d.info.device_id)}>{d.info.name} · {gb(d.schedulable_mb)}</Text>
              </Pressable>
            ))}
          </View>
        </View>

        <View>
          <Text style={label}>Memory to reserve (MB)</Text>
          <TextInput style={field} keyboardType="number-pad" placeholder={mode === "agent" ? "768" : "256"} placeholderTextColor={t.faint} value={mem} onChangeText={setMem} />
        </View>

        <Button title={busy ? "Starting…" : "Run"} kind="primary" onPress={submit} disabled={busy || !text.trim()} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
