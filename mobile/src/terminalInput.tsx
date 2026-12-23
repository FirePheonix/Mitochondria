// An input bar for a job that runs in a terminal: a text field, Send, and
// the keys a phone keyboard lacks. The thread screen shows it under the
// terminal output when `job.spec.pty` is set and the job is running.
import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import type { Api } from "./api";
import { mono, useTheme } from "./theme";

export interface TerminalInputProps {
  api: Api;
  jobId: string;
  /** Turn the bar off, e.g. once the job has ended. */
  disabled?: boolean;
  /** What the empty field says. */
  placeholder?: string;
}

/** The keys offered next to the text field, and what each sends. */
export const TERMINAL_KEYS: { label: string; data: string }[] = [
  { label: "Ctrl-C", data: "\x03" },
  { label: "Tab", data: "\t" },
  { label: "↑", data: "\x1b[A" },
  { label: "↓", data: "\x1b[B" },
  { label: "Esc", data: "\x1b" },
];

export function TerminalInput({ api, jobId, disabled, placeholder = "Type to the terminal" }: TerminalInputProps) {
  const t = useTheme();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);

  const send = async (data: string) => {
    try {
      await api.input(jobId, data);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  // Enter is a carriage return, as a terminal sends it.
  const submit = () => {
    const line = text;
    setText("");
    void send(line + "\r");
  };

  return (
    <View style={[s.wrap, { backgroundColor: t.panel, borderColor: t.border }]}>
      {error ? <Text style={[s.error, { color: t.text2 }]}>{error}</Text> : null}
      <View style={s.keys}>
        {TERMINAL_KEYS.map((k) => (
          <Pressable
            key={k.label}
            disabled={disabled}
            onPress={() => void send(k.data)}
            style={({ pressed }) => [s.key, { borderColor: t.border2, backgroundColor: pressed ? t.active : t.panel, opacity: disabled ? 0.4 : 1 }]}
          >
            <Text style={[s.keyText, { color: t.text2 }]}>{k.label}</Text>
          </Pressable>
        ))}
      </View>
      <View style={s.line}>
        <TextInput
          value={text}
          onChangeText={setText}
          onSubmitEditing={submit}
          editable={!disabled}
          placeholder={placeholder}
          placeholderTextColor={t.faint}
          autoCapitalize="none"
          autoCorrect={false}
          blurOnSubmit={false}
          style={[s.input, { color: t.text, borderColor: t.border2, fontFamily: mono }]}
        />
        <Pressable
          disabled={disabled}
          onPress={submit}
          style={({ pressed }) => [s.send, { borderColor: t.border2, backgroundColor: pressed ? t.active : t.panel, opacity: disabled ? 0.4 : 1 }]}
        >
          <Text style={[s.keyText, { color: t.text }]}>Send</Text>
        </Pressable>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { borderTopWidth: StyleSheet.hairlineWidth, padding: 8, gap: 8 },
  keys: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  key: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 6, paddingHorizontal: 10, paddingVertical: 6 },
  keyText: { fontSize: 13, fontWeight: "500" },
  line: { flexDirection: "row", gap: 8, alignItems: "center" },
  input: { flex: 1, borderWidth: StyleSheet.hairlineWidth, borderRadius: 6, paddingHorizontal: 10, paddingVertical: 8, fontSize: 14 },
  send: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 6, paddingHorizontal: 14, paddingVertical: 9 },
  error: { fontSize: 12 },
});
