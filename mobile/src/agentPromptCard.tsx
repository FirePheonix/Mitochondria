// "Prompt for your agents" on the phone: the prompt that gets Claude Code, Codex,
// Gemini CLI or OpenCode working across all of your devices, to copy or send to a computer.
import { useState } from "react";
import { Pressable, Share, Text, View } from "react-native";
import { agentPrompt } from "./agentPrompt";
import { useStore } from "./store";
import { mono, useTheme } from "./theme";
import { Button } from "./ui";

export function AgentPromptCard() {
  const t = useTheme();
  const { devices } = useStore();
  const [open, setOpen] = useState(false);
  const text = agentPrompt(devices);
  // Android's share sheet has Copy, and sends it to a computer (chat, email, Quick Share) too.
  const share = () => Share.share({ message: text, title: "Prompt for your agents" }).catch(() => {});
  return (
    <View style={{ marginTop: 14, padding: 14, gap: 8, borderRadius: 12, borderWidth: 1, borderColor: t.border2, backgroundColor: t.panel }}>
      <Text style={{ color: t.text, fontSize: 15, fontWeight: "600" }}>Prompt for your agents</Text>
      <Text style={{ color: t.muted, fontSize: 13, lineHeight: 19 }}>
        Paste it into Claude Code, Codex, Gemini CLI or OpenCode on any of your computers, {"then add your task. It sets up the mito tools if they're missing and spreads the work over these devices."}
      </Text>
      <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
        <Button title="Copy or share" kind="primary" onPress={share} />
        <Pressable onPress={() => setOpen((v) => !v)} hitSlop={8} accessibilityRole="button">
          <Text style={{ color: t.muted, fontSize: 13 }}>{open ? "Hide the prompt" : "Read the prompt"}</Text>
        </Pressable>
      </View>
      {open ? (
        <Text selectable style={{ color: t.text2, fontFamily: mono, fontSize: 11.5, lineHeight: 17, padding: 10, borderRadius: 8, backgroundColor: t.term }}>
          {text}
        </Text>
      ) : null}
    </View>
  );
}
