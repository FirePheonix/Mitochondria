import { Stack, router, useLocalSearchParams } from "expo-router";
import { Alert, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { PartTags, SignInNotice } from "../../cell";
import { Pixel } from "../../Pixel";
import { useStore } from "../../store";
import { gb, useTheme } from "../../theme";
import { Button, Dot, KV, MemBar, MemoryBar, Row, deviceState, jobTitle, s } from "../../ui";

export default function DeviceDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { devices, jobs, api, upsertDevice } = useStore();
  const d = devices.find((x) => x.info.device_id === id);
  if (!d) return <View style={{ flex: 1, backgroundColor: t.bg }} />;

  const r = d.resources;
  const st = deviceState(d);
  const used = Math.max(0, r.mem_total_mb - r.mem_available_mb);
  const running = jobs.filter((j) => d.running_jobs.includes(j.id));
  const color = { online: t.green, paused: t.amber, draining: t.violet, offline: t.faint }[st];

  const drain = async () => {
    try { upsertDevice(await api!.drain(d.info.device_id, !d.draining)); } catch (e) { Alert.alert("Failed", String(e)); }
  };

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <Stack.Screen options={{ title: d.info.name }} />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 18 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <Pixel name="cell" height={34} still={!d.online} />
          <View style={{ flex: 1, gap: 6 }}>
            <View style={s.line}>
              <Dot color={color} />
              <Text style={{ color: t.muted }}>{st} · {d.info.platform} · {d.info.arch}</Text>
            </View>
            <PartTags px="cell" also={["atp"]} />
          </View>
        </View>
        {d.online ? <SignInNotice deviceId={d.info.device_id} agents={r.signed_out ?? []} /> : null}
        {st === "paused" && <Text style={{ color: t.amber }}>Not taking new work: {r.not_accepting_reason}</Text>}

        <View style={{ gap: 8 }}>
          <View style={s.line}>
            <Text style={{ color: t.muted, fontWeight: "600", fontSize: 12, flex: 1 }}>Memory · ATP</Text>
            <Text style={[s.small, { color: t.text2 }]}>{gb(r.mem_available_mb)} free of {gb(r.mem_total_mb)}</Text>
          </View>
          <MemBar d={d} />
          <Text style={[s.small, { color: t.muted }]}>
            In use {gb(used)} · reserved by jobs {gb(d.reserved_mb)} · schedulable {gb(d.schedulable_mb)}
          </Text>
        </View>

        {d.online ? (
          <View style={{ gap: 8 }}>
            <Text style={{ color: t.muted, fontWeight: "600", fontSize: 12 }}>Where memory goes</Text>
            <MemoryBar d={d} jobs={running} />
          </View>
        ) : null}

        <View style={{ gap: 8 }}>
          <View style={s.line}>
            <Text style={{ color: t.muted, fontWeight: "600", fontSize: 12, flex: 1 }}>CPU</Text>
            <Text style={[s.small, { color: t.text2 }]}>{Math.round(r.cpu_usage)}% of {r.cpu_cores} cores</Text>
          </View>
          <View style={{ height: 6, borderRadius: 3, backgroundColor: t.track, overflow: "hidden" }}>
            <View style={{ width: `${Math.min(100, r.cpu_usage)}%`, height: 6, backgroundColor: t.accent }} />
          </View>
        </View>

        {running.length > 0 && (
          <View style={{ marginHorizontal: -16 }}>
            <Text style={{ color: t.muted, fontWeight: "600", fontSize: 12, paddingHorizontal: 16, paddingBottom: 6 }}>Running here</Text>
            {running.map((j) => (
              <Row key={j.id} onPress={() => router.push({ pathname: "/job/[id]", params: { id: j.id } })}>
                <View style={s.line}>
                  <Dot color={t.accent} />
                  <Text style={[s.name, { color: t.text, flex: 1 }]} numberOfLines={1}>{jobTitle(j)}</Text>
                  <Text style={[s.small, { color: t.muted }]}>{gb(j.spec.resources.mem_mb)}</Text>
                </View>
              </Row>
            ))}
          </View>
        )}

        <KV
          rows={[
            ["Agents", d.info.agents.map((a) => a.kind).join(", ") || "–"],
            ["OS", d.info.os_version || "–"],
            ["Kept free", `${gb(d.info.reserve_mb)} for the device`],
            ["Job slots", `${d.running_jobs.length} of ${d.info.max_concurrent_jobs}`],
            ["Battery", r.battery ? `${Math.round(r.battery.percent)}%${r.battery.charging ? ", charging" : ""}` : "–"],
            ["Disk free", r.disk_total_mb ? `${gb(r.disk_available_mb)} of ${gb(r.disk_total_mb)}` : "–"],
            ["Backends", d.info.backends.join(", ")],
            ["Tags", d.info.tags.join(", ") || "–"],
            ["Worker", `v${d.info.worker_version}`],
          ]}
        />
      </ScrollView>
      <View style={{ flexDirection: "row", gap: 10, padding: 16, paddingBottom: 16 + insets.bottom, borderTopWidth: 1, borderColor: t.border }}>
        <Button title={d.draining ? "Resume" : "Drain"} onPress={drain} disabled={!d.online} />
        <Button
          title="Run here"
          kind="primary"
          disabled={st !== "online"}
          onPress={() => router.push({ pathname: "/new", params: { device: d.info.device_id } })}
        />
      </View>
    </View>
  );
}
