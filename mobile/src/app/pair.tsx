import { router } from "expo-router";
import { useState } from "react";
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { normalizeUrl, pair, verify } from "../api";
import { useStore } from "../store";
import { useTheme } from "../theme";
import { Button } from "../ui";

export default function Pair() {
  const t = useTheme();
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
      <ScrollView contentContainerStyle={{ padding: 20, gap: 18 }} keyboardShouldPersistTaps="handled">
        <View style={{ gap: 6 }}>
          <Text style={{ color: t.text, fontSize: 24, fontWeight: "700" }}>Mitochondria</Text>
          <Text style={{ color: t.muted, fontSize: 15, lineHeight: 21 }}>
            Join your network to see every device, run jobs, and lend this phone to your network. On the computer running Mitochondria, open “Add a device”, choose “Mitochondria app (laptop or phone)”, and enter the address and code it shows.
          </Text>
        </View>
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
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
