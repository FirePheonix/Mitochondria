import { router } from "expo-router";
import { useState } from "react";
import { RefreshControl, SectionList, Text, View } from "react-native";
import { AgentPromptCard } from "../../agentPromptCard";
import { Page } from "../../Page";
import { useStore } from "../../store";
import { gb, ago, useTheme } from "../../theme";
import type { DeviceView } from "../../types";
import { agentName } from "../../terminals";
import { Badge, Dot, GroupHeader, MemBar, Row, deviceState, s } from "../../ui";

const ORDER = [
  ["online", "Online"],
  ["paused", "Paused"],
  ["draining", "Draining"],
  ["offline", "Offline"],
] as const;

export default function Devices() {
  const t = useTheme();
  const { devices, refresh } = useStore();
  const [refreshing, setRefreshing] = useState(false);

  const sections = ORDER.map(([key, title]) => ({ key, title, data: devices.filter((d) => deviceState(d) === key) })).filter(
    (x) => x.data.length,
  );
  const online = devices.filter((d) => d.online);
  const free = online.reduce((a, d) => a + d.resources.mem_available_mb, 0);
  const total = online.reduce((a, d) => a + d.resources.mem_total_mb, 0);
  const schedulable = online.reduce((a, d) => a + d.schedulable_mb, 0);
  const color = { online: t.green, paused: t.amber, draining: t.violet, offline: t.faint };

  return (
    <Page>
    <SectionList<DeviceView>
      style={{ backgroundColor: "transparent" }}
      sections={sections}
      keyExtractor={(d) => d.info.device_id}
      stickySectionHeadersEnabled
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await refresh().catch(() => {}); setRefreshing(false); }} />
      }
      ListHeaderComponent={
        <View style={{ padding: 16, gap: 2 }}>
          <Text style={{ color: t.muted, fontSize: 12, fontWeight: "600" }}>Free memory · ATP</Text>
          <Text style={{ color: t.text, fontSize: 26, fontWeight: "600", fontVariant: ["tabular-nums"] }}>
            {(free / 1024).toFixed(1)} <Text style={{ fontSize: 14, color: t.muted, fontWeight: "500" }}>GB free of {gb(total)}</Text>
          </Text>
          <Text style={{ color: t.muted, fontSize: 12 }}>
            {online.length} of {devices.length} cells online · {gb(schedulable)} ready for work
          </Text>
          {devices.length ? <AgentPromptCard /> : null}
        </View>
      }
      ListEmptyComponent={
        <View style={{ padding: 32, alignItems: "center", gap: 8 }}>
          <Text style={{ color: t.text, fontWeight: "600", fontSize: 16 }}>No devices yet</Text>
          <Text style={{ color: t.muted, textAlign: "center" }}>
            Start a worker on a laptop, desktop or in Termux on this phone. It will show up here.
          </Text>
        </View>
      }
      renderSectionHeader={({ section }) => <GroupHeader title={section.title} count={section.data.length} />}
      renderItem={({ item: d }) => {
        const st = deviceState(d);
        const r = d.resources;
        return (
          <Row onPress={() => router.push({ pathname: "/device/[id]", params: { id: d.info.device_id } })}>
            <View style={s.line}>
              <Dot color={color[st]} />
              <Text style={[s.name, { color: t.text }]} numberOfLines={1}>{d.info.name}</Text>
              <Badge label={d.info.platform} />
              <View style={{ flex: 1 }} />
              {d.online ? (
                <Text style={[s.small, { color: t.text2, fontWeight: "600" }]}>
                  {(r.mem_available_mb / 1024).toFixed(1)} / {(r.mem_total_mb / 1024).toFixed(1)} GB
                </Text>
              ) : (
                <Text style={[s.small, { color: t.faint }]}>{ago(d.last_seen_ms)}</Text>
              )}
            </View>
            {d.online && <MemBar d={d} style={{ marginTop: 4 }} />}
            {d.online && r.signed_out?.length ? (
              <Text style={[s.small, { color: t.amber }]} numberOfLines={1}>
                {r.signed_out.map(agentName).join(", ")} not signed in · tap to sign in
              </Text>
            ) : null}
            <View style={s.line}>
              {st === "paused" ? (
                <Text style={[s.small, { color: t.amber }]} numberOfLines={1}>{r.not_accepting_reason}</Text>
              ) : (
                <Text style={[s.small, { color: t.muted }]} numberOfLines={1}>
                  {d.online ? `${Math.round(r.cpu_usage)}% cpu · ${d.running_jobs.length} jobs` : "offline"}
                  {d.info.agents.length ? ` · ${d.info.agents.map((a) => a.kind).join(", ")}` : ""}
                </Text>
              )}
              <View style={{ flex: 1 }} />
              {r.battery && (
                <Text style={[s.small, { color: t.muted }]}>
                  {Math.round(r.battery.percent)}%{r.battery.charging ? "+" : ""}
                </Text>
              )}
            </View>
          </Row>
        );
      }}
    />
    </Page>
  );
}
