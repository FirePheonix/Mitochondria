import { useFocusEffect, router } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { FlatList, Pressable, RefreshControl, Text, View } from "react-native";
import { useStore } from "../../store";
import { useTheme } from "../../theme";
import { buildTree, flattenTree, isLive, jobLabel, shortMs } from "../../shared";
import { Dot, jobColor } from "../../ui";
import type { Job } from "../../types";

const LANE_HUES = [215, 160, 35, 300, 5, 85, 255, 190];
function laneColor(id?: string) {
  let x = 0;
  for (const c of id ?? "") x = (x * 31 + c.charCodeAt(0)) >>> 0;
  return `hsl(${LANE_HUES[x % LANE_HUES.length]}, 62%, 58%)`;
}

export default function Live() {
  const t = useTheme();
  const { jobs, refresh, deviceName } = useStore();
  const [now, setNow] = useState(() => Date.now());
  const [refreshing, setRefreshing] = useState(false);

  // The clock ticks only while this tab is on screen.
  useFocusEffect(
    useCallback(() => {
      setNow(Date.now());
      const id = setInterval(() => setNow(Date.now()), 1000);
      return () => clearInterval(id);
    }, []),
  );

  const rows = useMemo(() => {
    const shown = jobs.filter((j) => j.spec.kind.type === "agent" || j.spec.group || j.spec.parent || isLive(j));
    const live = shown.filter((j) => isLive(j) || j.state === "queued");
    const done = shown.filter((j) => !isLive(j) && j.state !== "queued").slice(0, 20);
    return flattenTree(buildTree([...live, ...done]));
  }, [jobs]);
  const order = useMemo(() => rows.filter((r) => r.node.job).map((r) => r.node.job!.id), [rows]);

  const open = (j: Job) => router.push({ pathname: "/thread/[id]", params: { id: j.id, ids: order.join(",") } });

  return (
    <FlatList
      data={rows}
      keyExtractor={(r, i) => r.node.job?.id ?? `g${i}`}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await refresh().catch(() => {}); setRefreshing(false); }} />}
      contentContainerStyle={{ padding: 12, gap: 8, flexGrow: 1 }}
      ListEmptyComponent={
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 6, padding: 30 }}>
          <Text style={{ color: t.text, fontWeight: "600", fontSize: 16 }}>No agents yet</Text>
          <Text style={{ color: t.muted, textAlign: "center" }}>Agents you start on any device show up here as threads, and you can watch them work.</Text>
        </View>
      }
      renderItem={({ item }) => {
        const { node, depth } = item;
        const j = node.job;
        if (!j) {
          return <Text style={{ color: t.muted, fontWeight: "600", marginLeft: depth * 16, marginTop: 6 }}>◆ Orchestrator session</Text>;
        }
        const a = j.activity;
        const note = isLive(j) && a?.now && !a.done ? a.now : j.state.replace("_", " ");
        const elapsed = j.started_ms ? shortMs((j.finished_ms ?? now) - j.started_ms) : "";
        const meta = [deviceName(j.device_id), elapsed, a?.cost_usd != null ? `$${a.cost_usd.toFixed(2)}` : ""].filter(Boolean).join(" · ");
        return (
          <Pressable
            onPress={() => open(j)}
            style={({ pressed }) => ({ marginLeft: depth * 16, flexDirection: "row", borderRadius: 12, borderWidth: 1, borderColor: t.border, backgroundColor: pressed ? t.active : t.panel, overflow: "hidden" })}
          >
            <View style={{ width: 4, backgroundColor: laneColor(j.device_id) }} />
            <View style={{ flex: 1, padding: 12, gap: 3 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Dot color={jobColor(j, t)} />
                <Text numberOfLines={1} style={{ color: t.text, fontWeight: "600", flex: 1 }}>{jobLabel(j)}</Text>
              </View>
              <Text numberOfLines={1} style={{ color: t.text2, fontSize: 13 }}>{note}</Text>
              <Text numberOfLines={1} style={{ color: t.faint, fontSize: 12 }}>{meta}</Text>
            </View>
          </Pressable>
        );
      }}
    />
  );
}
