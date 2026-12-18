import { router } from "expo-router";
import { useState } from "react";
import { Alert, Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, useColorScheme, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { normalizeUrl, pair, verify } from "../api";
import { useStore } from "../store";
import { useTheme } from "../theme";
import { Button } from "../ui";

export default function Pair() {
  const t = useTheme();
  const night = useColorScheme() === "dark";
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  // the sky fills the top of the screen and fades out (the fade is in the image) behind the form
  const skyHeight = Math.min(width * 1.05, 520) + insets.top;
  const { signIn } = useStore();
  const [url, setUrl] = useState("");
  const [code, setCode] = useState("");
  const [useToken, setUseToken] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const field = { color: t.text, backgroundColor: t.panel, borderColor: t.border2, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 12, fontSize: 16 } as const;
  const label = { color: t.muted, fontSize: 12, fontWeight: "600" as const, marginBottom: 6 };

  const connect = async () => {
    setBusy(true);
    setError(null);
    try {
      const session = useToken ? { url: normalizeUrl(url), token: code.trim(), workerToken: code.trim() } : await pair(url, code);
      if (useToken) {
        // Nothing is spent yet, so make sure the token works before saving it.
        await verify(session);
        await signIn(session);
      } else {
        // The one-time code is spent: keep the token whatever happens next.
        await signIn(session);
        try {
          await verify(session);
        } catch (e) {
          Alert.alert("Paired, but the check failed", e instanceof Error ? e.message : String(e));
        }
      }
      router.replace("/");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: t.bg }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingTop: insets.top + 56, paddingBottom: insets.bottom + 28 }} keyboardShouldPersistTaps="handled">
        <Image
          source={require("../../assets/sky.webp")}
          resizeMode="cover"
          style={{ position: "absolute", top: 0, left: 0, width, height: skyHeight, opacity: night ? 0.45 : 1 }}
          accessibilityIgnoresInvertColors
        />
        <View style={{ gap: 8, marginBottom: 34 }}>
          <Text style={{ color: t.text, fontSize: 38, fontWeight: "800", letterSpacing: -1.2 }}>Mitochondria</Text>
          <Text style={{ color: t.text2, fontSize: 17, lineHeight: 23, maxWidth: 280 }}>Your devices, working as one computer.</Text>
        </View>
        <View
          style={{
            gap: 18,
            padding: 18,
            borderRadius: 22,
            backgroundColor: night ? "rgba(15,15,16,0.86)" : "rgba(255,255,255,0.9)",
            borderWidth: 1,
            borderColor: night ? t.border2 : "rgba(255,255,255,0.95)",
            shadowColor: "#14285a",
            shadowOpacity: night ? 0 : 0.18,
            shadowRadius: 24,
            shadowOffset: { width: 0, height: 14 },
            elevation: night ? 0 : 6,
          }}
        >
          <Text style={{ color: t.muted, fontSize: 15, lineHeight: 21 }}>
            Join your network to see every device, run jobs, and lend this phone to your network. On the computer running Mitochondria, open “Add a device”, choose “Mitochondria app (laptop or phone)”, and enter the address and code it shows.
          </Text>
          <View>
            <Text style={label}>Coordinator address</Text>
            <TextInput style={field} autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder="192.168.1.20:7070 or 100.x.y.z" placeholderTextColor={t.faint} value={url} onChangeText={setUrl} />
          </View>
          <View>
            <Text style={label}>{useToken ? "Token" : "Pairing code"}</Text>
            <TextInput
              style={[field, useToken ? {} : { fontSize: 24, letterSpacing: 6, fontWeight: "600" }]}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType={useToken ? "default" : "number-pad"}
              maxLength={useToken ? 200 : 7}
              placeholder={useToken ? "paste the admin token" : "123456"}
              placeholderTextColor={t.faint}
              value={code}
              onChangeText={setCode}
              secureTextEntry={useToken}
            />
          </View>
          {error ? <Text style={{ color: t.red }}>{error}</Text> : null}
          <Button title={busy ? "Connecting…" : "Connect"} kind="primary" onPress={connect} disabled={busy || !url.trim() || !code.trim()} />
          <Pressable onPress={() => { setUseToken(!useToken); setCode(""); }}>
            <Text style={{ color: t.accent, textAlign: "center" }}>{useToken ? "Use a pairing code instead" : "Use a token instead"}</Text>
          </Pressable>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
