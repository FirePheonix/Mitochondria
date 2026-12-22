// The pieces that tell Mitochondria as a cell: a part's tag, a story, the
// character rising into a tab's header, and the card a long press on a tab
// shows (the phone's version of the desktop's hover card).
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Animated, Easing, Linking, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { part, scene, sceneVideo, type Px, type SceneId } from "./anatomy";
import { DropoutArt } from "./iso/dropout";
import { FleetArt } from "./iso/fleet";
import { PatchArt } from "./iso/patch";
import { Pixel, useReducedMotion } from "./Pixel";
import { mix } from "./color";
import { useTheme } from "./theme";
import { agentName } from "./terminals";
import type { TabPart } from "./tour";

/** "Nucleus = your main laptop", in the part's own tint. */
export function PartTag({ px }: { px: Px }) {
  const t = useTheme();
  const p = part(px);
  return (
    <View style={[st.tag, { borderColor: mix(p.tint, 40, "transparent"), backgroundColor: mix(p.tint, 10, "transparent") }]}>
      <View style={{ width: 6, height: 6, borderRadius: 1, backgroundColor: p.tint }} />
      <Text style={{ color: t.text2, fontSize: 11.5 }}>
        <Text style={{ fontWeight: "700", color: t.text }}>{p.name}</Text> = {p.is}
      </Text>
    </View>
  );
}

export function PartTags({ px, also }: { px: Px; also?: Px[] }) {
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
      {[px, ...(also ?? [])].map((p) => <PartTag key={p} px={p} />)}
    </View>
  );
}

const ART: Record<SceneId, (p: { run?: boolean }) => React.JSX.Element> = { fleet: FleetArt, dropout: DropoutArt, patch: PatchArt };

/** A story: the drawing, live; when it has a recorded video, a link to watch it (streamed from its link, never in the app). */
export function Story({ id, run = true, caption = true }: { id: SceneId; run?: boolean; caption?: boolean }) {
  const t = useTheme();
  const s = scene(id);
  const video = sceneVideo(s);
  const Art = ART[id];
  return (
    <View style={{ gap: 8 }}>
      <View style={[st.art, { borderColor: t.border, backgroundColor: t.panel }]}>
        <Art run={run} />
      </View>
      {caption ? (
        <View style={{ gap: 3 }}>
          <Text style={{ color: t.text, fontWeight: "600", fontSize: 14 }}>{s.title}</Text>
          <Text style={{ color: t.muted, fontSize: 13, lineHeight: 18 }}>{s.text}</Text>
          {video ? (
            <Pressable onPress={() => Linking.openURL(video)} hitSlop={6}>
              <Text style={{ color: t.accent, fontWeight: "600", fontSize: 13, marginTop: 2 }}>Watch the video</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/** A tab's title with its character rising in each time the tab opens. */
export function TabTitle({ title, px }: { title: string; px: Px }) {
  const t = useTheme();
  const reduce = useReducedMotion();
  const [rise] = useState(() => new Animated.Value(1));
  useFocusEffect(
    useCallback(() => {
      if (reduce) return;
      rise.setValue(0);
      Animated.timing(rise, { toValue: 1, duration: 520, easing: Easing.out(Easing.back(1.6)), useNativeDriver: true }).start();
    }, [reduce, rise]),
  );
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <Animated.View style={{ opacity: rise, transform: [{ translateY: rise.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }] }}>
        <Pixel name={px} height={20} />
      </Animated.View>
      <Text style={{ color: t.text, fontSize: 17, fontWeight: "600" }}>{title}</Text>
    </View>
  );
}

/** What a tab is, as a part of the cell: shown on a long press of the tab. */
export function PeekCard({ info, onClose }: { info: (TabPart & { tab: string }) | null; onClose: () => void }) {
  const t = useTheme();
  return (
    <Modal visible={!!info} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={[st.veil, { backgroundColor: "rgba(0,0,0,0.35)" }]} onPress={onClose} accessibilityLabel="Close">
        {info ? (
          <View style={[st.peek, { backgroundColor: t.panel, borderColor: t.border2 }]}>
            <Pixel name={info.px} height={44} />
            <Text style={{ color: t.text, fontSize: 16, fontWeight: "700" }}>{info.title}</Text>
            <PartTags px={info.px} also={info.also} />
            <Text style={{ color: t.muted, fontSize: 13.5, lineHeight: 19 }}>{info.text}</Text>
          </View>
        ) : null}
      </Pressable>
    </Modal>
  );
}

const st = StyleSheet.create({
  tag: { flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
  art: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, padding: 8, overflow: "hidden" },
  veil: { flex: 1, justifyContent: "flex-end", padding: 14, paddingBottom: 96 },
  peek: { borderWidth: 1, borderRadius: 16, padding: 16, gap: 10 },
  notice: { flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderRadius: 12, padding: 12 },
  noticeBtn: { height: 32, paddingHorizontal: 12, borderRadius: 8, alignItems: "center", justifyContent: "center" },
});

/** On a device that says an agent isn't signed in: what that means, and a way to sign it in from here. */
export function SignInNotice({ deviceId, agents }: { deviceId: string; agents: string[] }) {
  const t = useTheme();
  if (!agents.length) return null;
  return (
    <View style={{ gap: 8 }}>
      {agents.map((a) => (
        <View key={a} style={[st.notice, { borderColor: mix(t.amber, 45, "transparent"), backgroundColor: mix(t.amber, 9, t.panel) }]}>
          <Pixel name="cell" height={24} still />
          <View style={{ flex: 1 }}>
            <Text style={{ color: t.text, fontWeight: "600", fontSize: 14 }}>{agentName(a)} isn&apos;t signed in here</Text>
            <Text style={{ color: t.muted, fontSize: 12.5, lineHeight: 17 }}>Its jobs skip this device until it is.</Text>
          </View>
          <Pressable
            onPress={() => router.push({ pathname: "/signin/[id]", params: { id: deviceId, agent: a } })}
            style={[st.noticeBtn, { backgroundColor: t.primaryBg }]}
            accessibilityRole="button"
            accessibilityLabel={`Sign ${agentName(a)} in`}
          >
            <Text style={{ color: t.primaryText, fontWeight: "600", fontSize: 13 }}>Sign in</Text>
          </Pressable>
        </View>
      ))}
    </View>
  );
}
