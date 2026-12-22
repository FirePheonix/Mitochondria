// How it works: Mitochondria as a cell (the anatomy), then three short
// stories drawn in the website's isometric style. The same words as the
// desktop's "How it works" sheet.
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { PARTS } from "../anatomy";
import { Story } from "../cell";
import { mix } from "../color";
import { Pixel } from "../Pixel";
import { useTheme } from "../theme";

export default function HowItWorks() {
  const t = useTheme();
  const mito = PARTS.find((p) => p.px === "mito")!;
  const rest = PARTS.filter((p) => p.px !== "mito");
  return (
    <ScrollView style={{ flex: 1, backgroundColor: t.bg }} contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 40 }}>
      <Text style={{ color: t.text2, fontSize: 15, lineHeight: 22 }}>
        Think of your devices as one living cell. Your main laptop is the nucleus, your network is the membrane, every device is a cell of its own, and the
        memory and CPU they can spare is ATP: the energy your agents run on.
      </Text>

      <Card tint={mito.tint}>
        <Pixel name="mito" height={34} />
        <Name name={mito.name} is={mito.is} />
        <Text style={{ color: t.muted, fontSize: 13.5, lineHeight: 19 }}>{mito.text}</Text>
      </Card>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
        {rest.map((p) => (
          <View key={p.px} style={{ width: "47.5%", flexGrow: 1 }}>
            <Card tint={p.tint}>
              <Pixel name={p.px} height={30} />
              <Name name={p.name} is={p.is} />
              <Text style={{ color: t.muted, fontSize: 12.5, lineHeight: 17 }}>{p.text}</Text>
            </Card>
          </View>
        ))}
      </View>

      <Text style={{ color: t.text, fontSize: 17, fontWeight: "700", marginTop: 14 }}>Three stories</Text>
      <Story id="fleet" />
      <Story id="dropout" />
      <Story id="patch" />
    </ScrollView>
  );

  function Name({ name, is }: { name: string; is: string }) {
    return (
      <Text style={{ color: t.text, fontSize: 15, fontWeight: "700" }}>
        {name} <Text style={{ color: t.muted, fontWeight: "500" }}>= {is}</Text>
      </Text>
    );
  }
}

function Card({ tint, children }: { tint: string; children: React.ReactNode }) {
  const t = useTheme();
  return (
    <View style={[st.card, { backgroundColor: t.panel, borderColor: mix(tint, 30, t.border), flex: 1 }]}>
      <View style={[st.glow, { backgroundColor: mix(tint, 12, "transparent") }]} />
      {children}
    </View>
  );
}

const st = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 14, padding: 14, gap: 8, overflow: "hidden" },
  glow: { position: "absolute", top: -40, right: -40, width: 120, height: 120, borderRadius: 60 },
});
