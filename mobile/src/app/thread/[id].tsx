import { Stack, useLocalSearchParams } from "expo-router";
import { useMemo, useRef, useState } from "react";
import { FlatList, Pressable, Text, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent, type TextInputInstance } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useStore } from "../../store";
import { useTheme } from "../../theme";
import { jobLabel } from "../../shared";
import { useKeyboardHeight } from "../../keyboard";
import { TerminalInput } from "../../terminalInput";
import { TerminalView, TranscriptView, useThreadLog } from "../../transcript";

/** One thread's full-screen page. Logs load for the page on screen and its neighbours. */
function Page({ id, near, width }: { id: string; near: boolean; width: number }) {
  const t = useTheme();
  const { jobs, deviceName, api } = useStore();
  const job = jobs.find((j) => j.id === id);
  const { log } = useThreadLog(id, near);
  const field = useRef<TextInputInstance>(null);
  const [tab, setTab] = useState<"transcript" | "terminal" | null>(null);
  if (!job) return <View style={{ width }} />;
  const effective = tab ?? (log?.A ? "transcript" : "terminal");
  return (
    <View style={{ width, flex: 1, backgroundColor: t.panel }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingVertical: 8, borderBottomWidth: 1, borderColor: t.border }}>
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={{ color: t.text, fontWeight: "600" }}>{jobLabel(job)}</Text>
          <Text numberOfLines={1} style={{ color: t.muted, fontSize: 12 }}>{deviceName(job.device_id)} · {job.state.replace("_", " ")}</Text>
        </View>
        {log?.A ? (["transcript", "terminal"] as const).map((k) => (
          <Pressable key={k} onPress={() => setTab(k)} hitSlop={8} style={{ paddingHorizontal: 9, paddingVertical: 4, borderRadius: 6, backgroundColor: effective === k ? t.active : "transparent" }}>
            <Text style={{ color: effective === k ? t.text : t.muted, fontSize: 12 }}>{k === "transcript" ? "Transcript" : "Terminal"}</Text>
          </Pressable>
        )) : null}
      </View>
      {effective === "transcript" && log?.A ? <TranscriptView log={log} job={job} /> : <TerminalView log={log} cols={job.spec.pty?.cols} onTap={() => field.current?.focus()} />}
      {job.spec.pty && api && effective === "terminal" ? <TerminalInput field={field} api={api} jobId={job.id} disabled={job.state !== "running"} /> : null}
    </View>
  );
}

export default function Thread() {
  const { id, ids } = useLocalSearchParams<{ id: string; ids?: string }>();
  const t = useTheme();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  const { jobs } = useStore();
  const order = useMemo(() => {
    const list = (ids ?? "").split(",").filter(Boolean);
    return list.includes(id) ? list : [id];
  }, [id, ids]);
  const [index, setIndex] = useState(() => Math.max(0, order.indexOf(id)));
  const ref = useRef<FlatList<string>>(null);
  const current = jobs.find((j) => j.id === order[index]);

  const onEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => setIndex(Math.round(e.nativeEvent.contentOffset.x / width));

  return (
    <View style={{ flex: 1, backgroundColor: t.bg, paddingBottom: keyboard + insets.bottom }}>
      <Stack.Screen options={{ title: current ? jobLabel(current) : "Thread" }} />
      <FlatList
        ref={ref}
        data={order}
        horizontal
        keyboardShouldPersistTaps="handled"
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        keyExtractor={(x) => x}
        initialScrollIndex={Math.max(0, order.indexOf(id))}
        getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
        onMomentumScrollEnd={onEnd}
        renderItem={({ item, index: i }) => <Page id={item} near={Math.abs(i - index) <= 1} width={width} />}
      />
      {order.length > 1 ? (
        <Text style={{ textAlign: "center", color: t.faint, fontSize: 12, paddingVertical: 6 }}>{index + 1} of {order.length} · swipe for the next thread</Text>
      ) : null}
    </View>
  );
}
