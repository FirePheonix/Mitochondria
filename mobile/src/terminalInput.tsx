// An input bar for a job that runs in a terminal: a text field, Send, and
// the keys a phone keyboard lacks. The thread screen shows it under the
// terminal output when `job.spec.pty` is set and the job is running.
import * as Clipboard from "expo-clipboard";
import { useRef, useState, type RefObject } from "react";
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputInstance } from "react-native";
import type { Api } from "./api";
import { ENTER_AFTER_MS, TERMINAL_KEYS, cleanPaste, lineParts } from "./terminalKeys";
import { mono, useTheme } from "./theme";

export interface TerminalInputProps {
  api: Api;
  jobId: string;
  /** Turn the bar off, e.g. once the job has ended. */
  disabled?: boolean;
  /** What the empty field says. */
  placeholder?: string;
  /** The text field, so tapping the terminal can open the keyboard. */
  field?: RefObject<TextInputInstance | null>;
}

export function TerminalInput({ api, jobId, disabled, placeholder = "Type to the terminal", field }: TerminalInputProps) {
  const t = useTheme();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);

  // One at a time, so keys arrive in the order they were pressed.
  const last = useRef<Promise<void>>(Promise.resolve());

  const send = (parts: string[], unsent?: string) => {
    last.current = last.current.then(async () => {
      try {
        for (const [i, data] of parts.entries()) {
          if (i) await new Promise((r) => setTimeout(r, ENTER_AFTER_MS));
          await api.input(jobId, data);
          unsent = undefined; // it arrived: don't offer it again
        }
        setError(null);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        // Don't lose what was typed, unless something new is there already.
        if (unsent) setText((now) => now || unsent!);
      }
    });
  };
  const submit = () => {
    const line = text;
    setText("");
    send(lineParts(line), line);
  };
  const paste = async () => {
    try {
      const got = cleanPaste(await Clipboard.getStringAsync());
      if (got) setText((now) => now + got);
      setError(got ? null : "Nothing to paste: the clipboard has no text.");
    } catch {
      setError("Couldn't read the clipboard. Press and hold in the field below to paste.");
    }
  };

  return (
    <View style={[s.wrap, { backgroundColor: t.panel, borderColor: t.border }]}>
      {error ? <Text style={[s.error, { color: t.text2 }]}>{error}</Text> : null}
      <View style={s.keys}>
        <Pressable
          disabled={disabled}
          onPress={() => void paste()}
          accessibilityRole="button"
          style={({ pressed }) => [s.key, { borderColor: t.border2, backgroundColor: pressed ? t.active : t.btnBg, opacity: disabled ? 0.4 : 1 }]}
        >
          <Text style={[s.keyText, { color: t.text }]}>Paste</Text>
        </Pressable>
        {TERMINAL_KEYS.map((k) => (
          <Pressable
            key={k.label}
            disabled={disabled}
            onPress={() => send([k.data])}
            style={({ pressed }) => [s.key, { borderColor: t.border2, backgroundColor: pressed ? t.active : t.panel, opacity: disabled ? 0.4 : 1 }]}
          >
            <Text style={[s.keyText, { color: t.text2 }]}>{k.label}</Text>
          </Pressable>
        ))}
      </View>
      <View style={s.line}>
        <TextInput
          ref={field}
          value={text}
          onChangeText={setText}
          onSubmitEditing={submit}
          editable={!disabled}
          placeholder={placeholder}
          placeholderTextColor={t.faint}
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          autoComplete="off"
          importantForAutofill="no"
          returnKeyType="send"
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
  key: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 6, paddingHorizontal: 12, paddingVertical: 9 },
  keyText: { fontSize: 13, fontWeight: "500" },
  line: { flexDirection: "row", gap: 8, alignItems: "center" },
  input: { flex: 1, borderWidth: StyleSheet.hairlineWidth, borderRadius: 6, paddingHorizontal: 10, paddingVertical: 10, fontSize: 16 },
  send: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 6, paddingHorizontal: 16, paddingVertical: 12 },
  error: { fontSize: 12 },
});
