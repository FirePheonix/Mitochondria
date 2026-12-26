import { Link, Redirect, Tabs } from "expo-router";
import { Activity, Cpu, ListChecks, Plus, Settings, Smartphone, SquareTerminal } from "lucide-react-native";
import { useState } from "react";
import { Platform, Pressable, Text, View, type ColorValue } from "react-native";
import { PeekCard, TabTitle } from "../../cell";
import { usePrefs } from "../../prefs";
import { useStore } from "../../store";
import { useTheme } from "../../theme";
import { TAB_PARTS, type Tab, type TabPart } from "../../tour";
import { Tour } from "../../TourOverlay";

const ICONS = { live: Activity, terminals: SquareTerminal, index: Cpu, jobs: ListChecks, phone: Smartphone } as const;

function TabIcon({ tab, color }: { tab: Tab; color: ColorValue }) {
  const Icon = ICONS[tab];
  return <Icon size={21} color={color as string} strokeWidth={1.8} />;
}

export default function TabsLayout() {
  const t = useTheme();
  const { ready, session, live } = useStore();
  const { ready: prefsReady, welcoming } = usePrefs();
  const [peek, setPeek] = useState<(TabPart & { tab: string }) | null>(null);
  // A blink while storage is read: nothing to show, and the welcome's logo starts from an empty screen.
  if (!ready || !prefsReady) return <View style={{ flex: 1, backgroundColor: t.bg }} />;
  if (!session || welcoming) return <Redirect href="/welcome" />;

  const gear = (
    <Link href="/settings" asChild>
      <Pressable hitSlop={10} style={{ paddingHorizontal: 8 }} accessibilityLabel="Settings">
        <Settings size={20} color={t.muted} strokeWidth={1.8} />
      </Pressable>
    </Link>
  );
  const plus = (href: "/new" | "/terminal/new", label: string) => function HeaderRight() {
    return (
    <View style={{ flexDirection: "row", alignItems: "center", paddingRight: 8 }}>
      {gear}
      <Link href={href} asChild>
        <Pressable hitSlop={12} style={{ paddingHorizontal: 8 }} accessibilityLabel={label}>
          <Plus size={23} color={t.text} strokeWidth={1.8} />
        </Pressable>
      </Link>
    </View>
    );
  };
  const newJob = plus("/new", "New job");
  const newTerminal = plus("/terminal/new", "New terminal");
  const screen = (tab: Tab, title: string) => ({
    title,
    headerTitle: () => <TabTitle title={title} px={TAB_PARTS[tab].px} />,
    tabBarIcon: ({ color }: { color: ColorValue }) => <TabIcon tab={tab} color={color} />,
  });
  const peekOn = (tab: Tab) => ({ tabLongPress: () => setPeek({ ...TAB_PARTS[tab], tab }) });
  const status = () => (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 16 }}>
      <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: live ? t.green : t.red }} />
      <Text style={{ color: t.muted, fontSize: 12 }}>{live ? "Live" : "Offline"}</Text>
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <Tabs
        screenOptions={{
          headerStyle: { backgroundColor: t.bg },
          headerTintColor: t.text,
          headerShadowVisible: false,
          headerTitleStyle: { fontWeight: "600" },
          headerTitleAlign: "center",
          headerLeft: status,
          headerRight: newJob,
          tabBarStyle: { backgroundColor: t.bg, borderTopColor: t.border },
          tabBarActiveTintColor: t.text,
          tabBarInactiveTintColor: t.faint,
          sceneStyle: { backgroundColor: t.bg },
        }}
      >
        <Tabs.Screen name="live" options={screen("live", "Live")} listeners={peekOn("live")} />
        <Tabs.Screen name="terminals" options={{ ...screen("terminals", "Terminals"), headerRight: newTerminal }} listeners={peekOn("terminals")} />
        <Tabs.Screen name="index" options={screen("index", "Devices")} listeners={peekOn("index")} />
        <Tabs.Screen name="jobs" options={screen("jobs", "Jobs")} listeners={peekOn("jobs")} />
        <Tabs.Screen name="phone" options={{ ...screen("phone", "This phone"), href: Platform.OS === "android" ? undefined : null }} listeners={peekOn("phone")} />
      </Tabs>
      <Tour />
      <PeekCard info={peek} onClose={() => setPeek(null)} />
    </View>
  );
}
