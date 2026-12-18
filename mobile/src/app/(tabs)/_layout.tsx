import { Link, Redirect, Tabs } from "expo-router";
import { ActivityIndicator, Platform, Pressable, Text, View, type ColorValue } from "react-native";
import { useStore } from "../../store";
import { useTheme } from "../../theme";

function TabIcon({ shape, color }: { shape: "devices" | "jobs" | "phone" | "live" | "terminal"; color: ColorValue }) {
  if (shape === "phone") {
    return (
      <View style={{ width: 12, height: 19, borderRadius: 3, borderWidth: 1.6, borderColor: color, alignItems: "center", justifyContent: "flex-end", paddingBottom: 2 }}>
        <View style={{ width: 4, height: 1.6, borderRadius: 1, backgroundColor: color }} />
      </View>
    );
  }
  if (shape === "terminal") {
    return (
      <View style={{ width: 20, height: 16, borderRadius: 3, borderWidth: 1.6, borderColor: color, paddingLeft: 3, justifyContent: "center", gap: 2 }}>
        <View style={{ width: 5, height: 1.6, borderRadius: 1, backgroundColor: color, transform: [{ rotate: "35deg" }] }} />
        <View style={{ width: 5, height: 1.6, borderRadius: 1, backgroundColor: color, transform: [{ rotate: "-35deg" }], marginTop: -1 }} />
        <View style={{ position: "absolute", right: 3, bottom: 2.5, width: 5, height: 1.6, borderRadius: 1, backgroundColor: color }} />
      </View>
    );
  }
  if (shape === "live") {
    return (
      <View style={{ flexDirection: "row", gap: 3, height: 18, alignItems: "stretch" }}>
        {[0, 1, 2, 3].map((i) => (
          <View key={i} style={{ width: 2.4, borderRadius: 2, backgroundColor: color, opacity: i % 2 ? 0.55 : 1 }} />
        ))}
      </View>
    );
  }
  if (shape === "devices") {
    return (
      <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 2 }}>
        <View style={{ width: 15, height: 11, borderRadius: 2, borderWidth: 1.6, borderColor: color }} />
        <View style={{ width: 7, height: 13, borderRadius: 2, borderWidth: 1.6, borderColor: color }} />
      </View>
    );
  }
  return (
    <View style={{ gap: 3 }}>
      {[18, 18, 12].map((w, i) => (
        <View key={i} style={{ width: w, height: 1.8, borderRadius: 1, backgroundColor: color }} />
      ))}
    </View>
  );
}

export default function TabsLayout() {
  const t = useTheme();
  const { ready, session, live } = useStore();
  if (!ready) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: t.bg }}>
        <ActivityIndicator />
      </View>
    );
  }
  if (!session) return <Redirect href="/pair" />;

  const newJob = () => (
    <Link href="/new" asChild>
      <Pressable hitSlop={12} style={{ paddingHorizontal: 16 }}>
        <Text style={{ color: t.accent, fontSize: 26, fontWeight: "300", lineHeight: 28 }}>+</Text>
      </Pressable>
    </Link>
  );
  const newTerminal = () => (
    <Link href="/terminal/new" asChild>
      <Pressable hitSlop={12} style={{ paddingHorizontal: 16 }}>
        <Text style={{ color: t.accent, fontSize: 26, fontWeight: "300", lineHeight: 28 }}>+</Text>
      </Pressable>
    </Link>
  );
  const status = () => (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 16 }}>
      <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: live ? t.green : t.red }} />
      <Text style={{ color: t.muted, fontSize: 12 }}>{live ? "Live" : "Offline"}</Text>
    </View>
  );

  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: t.bg },
        headerTintColor: t.text,
        headerShadowVisible: false,
        headerTitleStyle: { fontWeight: "600" },
        headerLeft: status,
        headerRight: newJob,
        tabBarStyle: { backgroundColor: t.bg, borderTopColor: t.border },
        tabBarActiveTintColor: t.text,
        tabBarInactiveTintColor: t.faint,
        sceneStyle: { backgroundColor: t.bg },
      }}
    >
      <Tabs.Screen name="live" options={{ title: "Live", tabBarIcon: ({ color }) => <TabIcon shape="live" color={color} /> }} />
      <Tabs.Screen name="terminals" options={{ title: "Terminals", headerRight: newTerminal, tabBarIcon: ({ color }) => <TabIcon shape="terminal" color={color} /> }} />
      <Tabs.Screen name="index" options={{ title: "Devices", tabBarIcon: ({ color }) => <TabIcon shape="devices" color={color} /> }} />
      <Tabs.Screen name="jobs" options={{ title: "Jobs", tabBarIcon: ({ color }) => <TabIcon shape="jobs" color={color} /> }} />
      <Tabs.Screen
        name="phone"
        options={{ title: "This phone", href: Platform.OS === "android" ? undefined : null, tabBarIcon: ({ color }) => <TabIcon shape="phone" color={color} /> }}
      />
    </Tabs>
  );
}
