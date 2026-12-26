// Settings: how the app looks, the tour and How it works again, and which
// network this phone is in. There's no account: a phone joins a network with
// a pairing code, and disconnecting forgets it.
import Constants from "expo-constants";
import { router } from "expo-router";
import { BookOpen, ChevronRight, Map, Smartphone } from "lucide-react-native";
import type { ReactNode } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Pixel } from "../Pixel";
import { usePrefs } from "../prefs";
import { useStore } from "../store";
import { canSetUp } from "../setup";
import { useTheme } from "../theme";
import type { ThemePref } from "../tour";

const THEMES: [ThemePref, string][] = [["dark", "Dark"], ["light", "Light"], ["system", "Same as phone"]];

export default function SettingsScreen() {
  const t = useTheme();
  const { theme, setTheme, startTour } = usePrefs();
  const { session, signOut } = useStore();

  const label = { color: t.muted, fontSize: 12, fontWeight: "600" as const, marginBottom: 8, marginTop: 22, textTransform: "uppercase" as const, letterSpacing: 0.6 };

  const disconnect = () =>
    Alert.alert("Disconnect this phone?", "It leaves this network and stops sharing. To come back, pair it again with a new code.", [
      { text: "Cancel", style: "cancel" },
      { text: "Disconnect", style: "destructive", onPress: async () => { await signOut(); router.replace("/pair"); } },
    ]);

  return (
    <ScrollView style={{ flex: 1, backgroundColor: t.bg }} contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginTop: 4 }}>
        <Pixel name="mito" height={30} />
        <View>
          <Text style={{ color: t.text, fontSize: 17, fontWeight: "700" }}>Mitochondria</Text>
          <Text style={{ color: t.muted, fontSize: 12.5 }}>Version {Constants.expoConfig?.version ?? "?"} · no account, nothing in the cloud</Text>
        </View>
      </View>

      <Text style={label}>Appearance</Text>
      <View style={[st.seg, { backgroundColor: t.btnBg }]}>
        {THEMES.map(([v, name]) => (
          <Pressable key={v} onPress={() => setTheme(v)} style={[st.segItem, theme === v && { backgroundColor: t.primaryBg }]} accessibilityRole="button" accessibilityState={{ selected: theme === v }}>
            <Text style={{ color: theme === v ? t.primaryText : t.text, fontWeight: "600", fontSize: 13.5 }}>{name}</Text>
          </Pressable>
        ))}
      </View>

      <Text style={label}>Learn</Text>
      <Group>
        <Item icon={<BookOpen size={18} color={t.text2} />} title="How it works" sub="The cell: nucleus, membrane, ATP, and three short stories" onPress={() => router.push("/how")} />
        <Item icon={<Map size={18} color={t.text2} />} title="Take the tour again" sub="Walk through every tab and what it's for" onPress={() => { router.dismissAll(); startTour(); }} last={!canSetUp(session)} />
        {canSetUp(session) ? <Item icon={<Smartphone size={18} color={t.text2} />} title="Set up this phone" sub="Ubuntu and coding agents, as on the first run" onPress={() => router.push({ pathname: "/welcome", params: { step: "setup" } })} last /> : null}
      </Group>

      <Text style={label}>Network</Text>
      <Group>
        <View style={[st.item, { borderColor: t.border }]}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: t.text, fontSize: 15 }}>Nucleus</Text>
            <Text style={{ color: t.muted, fontSize: 12.5 }} selectable>{session?.url ?? "–"}{session?.role ? ` · ${session.role === "admin" ? "full control" : session.role}` : ""}</Text>
          </View>
        </View>
        <Pressable onPress={disconnect} style={({ pressed }) => [st.item, st.last, pressed && { backgroundColor: t.active }]} accessibilityRole="button">
          <Text style={{ color: t.red, fontSize: 15, fontWeight: "500" }}>Disconnect this phone</Text>
        </Pressable>
      </Group>
      <Text style={{ color: t.faint, fontSize: 12, lineHeight: 17, marginTop: 10 }}>
        This phone talks straight to your nucleus over your own network. Jobs, code and logs never pass through a Mitochondria server.
      </Text>
    </ScrollView>
  );
}

function Group({ children }: { children: ReactNode }) {
  const t = useTheme();
  return <View style={[st.group, { backgroundColor: t.panel, borderColor: t.border }]}>{children}</View>;
}

function Item({ icon, title, sub, onPress, last }: { icon: ReactNode; title: string; sub: string; onPress: () => void; last?: boolean }) {
  const t = useTheme();
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [st.item, { borderColor: t.border }, last && st.last, pressed && { backgroundColor: t.active }]} accessibilityRole="button">
      {icon}
      <View style={{ flex: 1 }}>
        <Text style={{ color: t.text, fontSize: 15 }}>{title}</Text>
        <Text style={{ color: t.muted, fontSize: 12.5 }}>{sub}</Text>
      </View>
      <ChevronRight size={18} color={t.faint} />
    </Pressable>
  );
}

const st = StyleSheet.create({
  seg: { flexDirection: "row", borderRadius: 10, padding: 3, gap: 3 },
  segItem: { flex: 1, height: 36, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  group: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, overflow: "hidden" },
  item: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  last: { borderBottomWidth: 0 },
});
