// The first-run tour: opens each tab behind a card that says what it is as a
// part of the cell, with a story where one helps. Shown once after pairing
// (until finished or skipped); Settings brings it back.
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { PartTags, Story } from "./cell";
import { Pixel } from "./Pixel";
import { usePrefs } from "./prefs";
import { useTheme } from "./theme";
import { tourSteps, type Tab } from "./tour";

const hrefOf = (tab: Tab) => (tab === "index" ? "/" : `/${tab}`) as "/";

export function Tour() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { touring, endTour } = usePrefs();
  const steps = tourSteps((tab) => tab !== "phone" || Platform.OS === "android");
  const [i, setI] = useState(0);
  const cur = steps[Math.min(i, steps.length - 1)];

  // Open the step's tab behind the card.
  useEffect(() => {
    if (touring) router.navigate(hrefOf(cur.tab));
  }, [touring, cur.tab]);

  if (!touring) return null;

  const last = i >= steps.length - 1;
  const done = () => { endTour(); setI(0); router.navigate("/"); };

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <View style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(0,0,0,0.28)" }]} />
      <View style={[st.card, { bottom: insets.bottom + 62, backgroundColor: t.panel, borderColor: t.border2 }]} accessibilityViewIsModal>
        <ScrollView contentContainerStyle={{ gap: 10 }} style={{ maxHeight: 520 }} bounces={false}>
          <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 10 }}>
            {[cur.px, ...(cur.also ?? [])].map((p) => <Pixel key={p} name={p} height={cur.scene ? 30 : 40} />)}
            <View style={{ flex: 1 }} />
            <Text style={{ color: t.faint, fontSize: 12, fontVariant: ["tabular-nums"] }}>{i + 1} of {steps.length}</Text>
          </View>
          <Text style={{ color: t.text, fontSize: 18, fontWeight: "700", letterSpacing: -0.2 }}>{cur.title}</Text>
          <PartTags px={cur.px} also={cur.also} />
          <Text style={{ color: t.text2, fontSize: 14, lineHeight: 20 }}>{cur.text}</Text>
          {cur.scene ? <Story key={cur.scene} id={cur.scene} caption={false} /> : null}
        </ScrollView>
        <View style={st.row}>
          <Pressable onPress={done} hitSlop={8} accessibilityRole="button">
            <Text style={{ color: t.muted, fontSize: 14 }}>{last ? "" : "Skip"}</Text>
          </Pressable>
          <View style={{ flex: 1 }} />
          {i > 0 ? (
            <Pressable onPress={() => setI(i - 1)} style={[st.btn, { backgroundColor: t.btnBg }]} accessibilityRole="button">
              <Text style={{ color: t.text, fontWeight: "600" }}>Back</Text>
            </Pressable>
          ) : null}
          <Pressable onPress={() => (last ? done() : setI(i + 1))} style={[st.btn, { backgroundColor: t.primaryBg }]} accessibilityRole="button">
            <Text style={{ color: t.primaryText, fontWeight: "600" }}>{last ? "Done" : "Next"}</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  card: { position: "absolute", left: 12, right: 12, borderWidth: 1, borderRadius: 18, padding: 16, gap: 12, shadowColor: "#000", shadowOpacity: 0.25, shadowRadius: 20, shadowOffset: { width: 0, height: 8 }, elevation: 12 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  btn: { height: 38, paddingHorizontal: 18, borderRadius: 10, alignItems: "center", justifyContent: "center" },
});
