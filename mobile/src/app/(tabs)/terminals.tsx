import { router } from "expo-router";
import { useMemo, useState } from "react";
import { FlatList, Pressable, RefreshControl, Text, View } from "react-native";
import { Page } from "../../Page";
import { useStore } from "../../store";
import { ago, useTheme } from "../../theme";
import { agentOf, isDone, isRunning, stateLabel, terminalJobs, terminalTitle } from "../../terminals";
import { AgentMark, Button, Dot, useNow, s } from "../../ui";
import type { Job } from "../../types";

export default function Terminals() {
  const t = useTheme();
  const { jobs, refresh, deviceName } = useStore();
  const [refreshing, setRefreshing] = useState(false);
  const now = useNow(30_000);
  const list = useMemo(() => terminalJobs(jobs, now), [jobs, now]);

  const dot = (j: Job) => (isDone(j) ? (j.state === "succeeded" || j.state === "cancelled" ? t.faint : t.red) : isRunning(j) ? t.green : t.amber);

  return (
    <Page>
    <FlatList
      style={{ backgroundColor: "transparent" }}
      data={list}
      keyExtractor={(j) => j.id}
      contentContainerStyle={{ flexGrow: 1 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await refresh().catch(() => {}); setRefreshing(false); }} />}
      ListEmptyComponent={
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 14, padding: 32 }}>
          <Text style={{ color: t.muted, textAlign: "center", fontSize: 15 }}>Open Claude Code, Codex or a shell on any of your devices.</Text>
          <View style={{ width: 180, flexDirection: "row" }}>
            <Button title="New terminal" kind="primary" onPress={() => router.push("/terminal/new")} />
          </View>
        </View>
      }
      renderItem={({ item: j }) => {
        const watching = !j.spec.pty;
        const where = (j.spec.workspace as { type?: string; path?: string } | undefined)?.path;
        return (
          <Pressable
            onPress={() => router.push({ pathname: "/job/[id]", params: { id: j.id } })}
            style={({ pressed }) => [s.row, { flexDirection: "row", alignItems: "center", gap: 12, borderColor: t.border, backgroundColor: pressed ? t.active : t.panel }]}
          >
            <AgentMark agent={agentOf(j)} />
            <View style={{ flex: 1, gap: 3 }}>
              <View style={s.line}>
                <Text style={[s.name, { color: t.text }]} numberOfLines={1}>{terminalTitle(j)}</Text>
                {watching ? <Text style={{ color: t.faint, fontSize: 12 }}>watching</Text> : null}
              </View>
              <Text style={{ color: t.muted, fontSize: 13 }} numberOfLines={1}>{deviceName(j.device_id)}</Text>
              {where ? <Text style={{ color: t.faint, fontSize: 12, fontFamily: "monospace" }} numberOfLines={1}>{where}</Text> : null}
            </View>
            <View style={{ alignItems: "flex-end", gap: 4 }}>
              <View style={s.line}>
                <Dot color={dot(j)} />
                <Text style={{ color: t.text2, fontSize: 13 }}>{stateLabel(j.state)}</Text>
              </View>
              {isDone(j) ? <Text style={{ color: t.faint, fontSize: 12 }}>{ago(j.finished_ms ?? j.created_ms)}</Text> : null}
            </View>
          </Pressable>
        );
      }}
    />
    </Page>
  );
}
