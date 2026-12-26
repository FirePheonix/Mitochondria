// Renders an agent's output on the phone: the shared parser (../../shared)
// turns log chunks into entries; this file only draws them.
import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, Text, View, type ScrollViewInstance } from "react-native";
import { useStore } from "./store";
import { mono, useTheme } from "./theme";
import { fitFontSize, TERM_PAD } from "./termfit";
import { ThreadLog, ansiToSpans, isLive, shortCount, shortMs, type Entry } from "./shared";
import type { Job, LogChunk } from "./types";

/** Follows one job's output: stored log first, then live chunks. */
export function useThreadLog(id: string, enabled: boolean): { log: ThreadLog | null; ver: number } {
  const { api, onLog, jobs } = useStore();
  const [state, setState] = useState<{ id: string; log: ThreadLog; ver: number } | null>(null);
  const job = jobs.find((j) => j.id === id);
  const ended = job ? !isLive(job) && job.state !== "queued" : false;
  const endedRef = useRef(ended);
  const kickRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!api || !enabled) return;
    let cancelled = false;
    const log = new ThreadLog();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let loaded = false;
    const bump = () => {
      timer = undefined;
      if (cancelled) return;
      if (loaded && endedRef.current && !log.final) log.finish(); // output is complete: pick transcript or terminal
      setState({ id, log, ver: log.ver });
    };
    const kick = () => { timer ??= setTimeout(bump, 120); };
    kickRef.current = kick;
    const off = onLog((jobId, c: LogChunk) => {
      if (jobId !== id) return;
      // A gap means a missed chunk: the paged fetch below fills it in order.
      if (log.after == null || c.seq === log.after + 1) { log.ingest(c); kick(); }
    });
    (async () => {
      let after: number | undefined;
      for (;;) {
        const page = await api.logs(id, after).catch(() => []);
        if (cancelled) return;
        page.forEach((c) => log.ingest(c));
        if (page.length < 5000) break;
        after = page[page.length - 1].seq;
      }
      loaded = true;
      kick();
    })();
    return () => { cancelled = true; kickRef.current = null; clearTimeout(timer); off(); };
  }, [api, id, enabled, onLog]);

  const cur = state && state.id === id ? state.log : null;
  useEffect(() => {
    endedRef.current = ended;
    kickRef.current?.();
  }, [ended]);
  return { log: cur, ver: state?.ver ?? 0 };
}

function EntryView({ e }: { e: Entry }) {
  const t = useTheme();
  const base = { fontFamily: mono, fontSize: 12, lineHeight: 18 } as const;
  switch (e.kind) {
    case "text":
      return <Text selectable style={{ color: t.text, fontSize: 14, lineHeight: 21, paddingVertical: 4 }}>{e.text}</Text>;
    case "call": {
      const i = e.title.indexOf("(");
      return (
        <Text selectable style={[base, { marginTop: 6, color: t.muted }]}>
          <Text style={{ color: t.green }}>● </Text>
          <Text style={{ color: t.text, fontWeight: "700" }}>{i > 0 ? e.title.slice(0, i) : e.title}</Text>
          {i > 0 ? e.title.slice(i) : ""}
        </Text>
      );
    }
    case "result":
      return (
        <Text selectable style={[base, { color: e.error ? t.red : t.muted }]}>
          <Text style={{ color: t.faint }}>{"  ⎿ "}</Text>
          {(e.lines.length ? e.lines : ["(no output)"]).join("\n     ")}
          {e.more ? <Text style={{ color: t.faint, fontStyle: "italic" }}>{`\n     … +${e.more} more lines`}</Text> : null}
        </Text>
      );
    case "diff":
      return (
        <View style={{ marginLeft: 14, marginVertical: 3, borderWidth: 1, borderColor: t.border, borderRadius: 8, overflow: "hidden" }}>
          <Text style={[base, { color: t.text, fontWeight: "600", paddingHorizontal: 8, paddingVertical: 3, backgroundColor: t.hover }]}>{e.file}</Text>
          {e.lines.map((l, i) => (
            <Text key={i} selectable style={[base, { paddingHorizontal: 8, color: l.op === "+" ? t.green : l.op === "-" ? t.red : t.muted, backgroundColor: l.op === "+" ? "rgba(63,168,119,0.14)" : l.op === "-" ? "rgba(224,96,90,0.14)" : undefined }]}>
              {l.op} {l.text}
            </Text>
          ))}
          {e.more ? <Text style={[base, { color: t.faint, paddingHorizontal: 8 }]}>{`… +${e.more} more lines`}</Text> : null}
        </View>
      );
    default:
      return <Text selectable style={[base, { color: t.muted }]}>{e.text}</Text>;
  }
}

export function TranscriptView({ log, job }: { log: ThreadLog | null; job: Job }) {
  const t = useTheme();
  const scroller = useRef<ScrollViewInstance>(null);
  const tr = log?.tr;
  const entries = tr?.entries() ?? [];
  const todos = tr?.todos() ?? [];
  const r = tr?.result();
  const a = job.activity;
  return (
    <View style={{ flex: 1 }}>
      {todos.length ? (
        <View style={{ paddingHorizontal: 14, paddingVertical: 8, borderBottomWidth: 1, borderColor: t.border, gap: 2 }}>
          {todos.map((x, i) => (
            <Text key={i} numberOfLines={1} style={{ fontSize: 12.5, color: x.done ? t.faint : x.active ? t.text : t.muted, textDecorationLine: x.done ? "line-through" : "none" }}>
              {x.done ? "☑ " : x.active ? "▸ " : "☐ "}{x.text}
            </Text>
          ))}
        </View>
      ) : null}
      <ScrollView
        ref={scroller}
        onContentSizeChange={() => scroller.current?.scrollToEnd({ animated: false })}
        contentContainerStyle={{ padding: 14, gap: 2 }}
      >
        {!entries.length ? <Text style={{ color: t.faint, fontFamily: mono, fontSize: 12 }}>Waiting for the agent…</Text> : null}
        {entries.map((e, i) => <EntryView key={i} e={e} />)}
      </ScrollView>
      <View style={{ paddingHorizontal: 14, paddingVertical: 8, borderTopWidth: 1, borderColor: t.border, flexDirection: "row", gap: 10 }}>
        {r ? (
          <>
            <Text style={{ color: r.is_error ? t.red : t.green, fontWeight: "700" }}>{r.is_error ? "✗ Error" : "✓ Done"}</Text>
            <Text style={{ color: t.muted }}>{[r.turns ? `${r.turns} turns` : "", r.duration_ms ? shortMs(r.duration_ms) : "", r.cost_usd != null ? `$${r.cost_usd.toFixed(2)}` : ""].filter(Boolean).join(" · ")}</Text>
          </>
        ) : isLive(job) ? (
          <Text style={{ color: t.muted }} numberOfLines={1}>◌ {a?.now && !a.done ? a.now : "Working…"}{a?.tokens ? `  ·  ${shortCount(a.tokens)} tokens` : ""}</Text>
        ) : (
          <Text style={{ color: t.muted }}>{job.state.replace("_", " ")}</Text>
        )}
      </View>
    </View>
  );
}

/** Raw output with colours, for agents with no transcript adapter. */
/** A terminal's screen. Programs like Claude Code draw for the terminal's full width
 *  (`cols`), so the text is scaled to fit the phone's width and nothing wraps; Zoom
 *  shows it at reading size, scrolled sideways. */
export function TerminalView({ log, cols, onTap }: { log: ThreadLog | null; cols?: number; onTap?: () => void }) {
  const t = useTheme();
  const scroller = useRef<ScrollViewInstance>(null);
  const [width, setWidth] = useState(0);
  const [zoom, setZoom] = useState(false);
  const lines = log ? ansiToSpans(log.term).slice(-800) : [];
  const widest = cols ?? Math.max(40, ...lines.map((l) => l.reduce((n, sp) => n + sp.text.length, 0)));
  const fit = fitFontSize(width, widest);
  const size = zoom ? 12 : fit;
  const body = (
      <Text selectable onPress={onTap} style={{ fontFamily: mono, fontSize: size, lineHeight: Math.round(size * 1.4), color: t.text2 }}>
        {lines.map((l, i) => (
          <Text key={i}>
            {l.map((sp, k) => (
              <Text key={k} style={{ color: sp.fg ?? undefined, backgroundColor: sp.bg ?? undefined, fontWeight: sp.bold ? "700" : undefined, fontStyle: sp.italic ? "italic" : undefined, textDecorationLine: sp.underline ? "underline" : undefined, opacity: sp.dim ? 0.65 : 1 }}>{sp.text}</Text>
            ))}
            {"\n"}
          </Text>
        ))}
      </Text>
  );
  return (
    <View style={{ flex: 1, backgroundColor: t.term }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <ScrollView ref={scroller} keyboardShouldPersistTaps="handled" onContentSizeChange={() => scroller.current?.scrollToEnd({ animated: false })}
        onLayout={() => scroller.current?.scrollToEnd({ animated: false })} contentContainerStyle={{ padding: TERM_PAD }}>
        {!lines.length ? <Text style={{ color: t.faint, fontFamily: mono, fontSize: 12 }}>No output yet.</Text> : null}
        {zoom ? <ScrollView horizontal showsHorizontalScrollIndicator>{body}</ScrollView> : body}
      </ScrollView>
      {fit < 12 && lines.length ? (
        <Pressable onPress={() => setZoom((z) => !z)} hitSlop={8} accessibilityRole="button"
          style={{ position: "absolute", top: 8, right: 8, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 7, backgroundColor: t.panel, borderWidth: 1, borderColor: t.border2 }}>
          <Text style={{ color: t.text, fontSize: 12, fontWeight: "600" }}>{zoom ? "Fit" : "Zoom"}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
