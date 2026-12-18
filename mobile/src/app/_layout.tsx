import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { WeftProvider } from "../store";
import { useTheme } from "../theme";

function Navigator() {
  const t = useTheme();
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: t.bg },
        headerTintColor: t.text,
        headerTitleStyle: { fontWeight: "600" },
        headerShadowVisible: false,
        contentStyle: { backgroundColor: t.bg },
      }}
    >
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="pair" options={{ title: "Connect", headerBackVisible: false }} />
      <Stack.Screen name="job/[id]" options={{ title: "Job" }} />
      <Stack.Screen name="thread/[id]" options={{ title: "Thread" }} />
      <Stack.Screen name="device/[id]" options={{ title: "Device" }} />
      <Stack.Screen name="terminal/new" options={{ title: "New terminal", presentation: "modal" }} />
      <Stack.Screen name="new" options={{ title: "New job", presentation: "modal" }} />
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <WeftProvider>
        <StatusBar style="auto" />
        <Navigator />
      </WeftProvider>
    </SafeAreaProvider>
  );
}
