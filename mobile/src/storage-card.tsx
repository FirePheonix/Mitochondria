import { useCallback, useEffect, useState } from "react";
import { Alert, Text, View, type ViewStyle } from "react-native";
import { MitoWorker, type StorageScan } from "../modules/mito-worker";
import { useTheme } from "./theme";
import { Button } from "./ui";

interface Row { kind: string; name: string; what: string; mb: number; inUse: string | null }

const NAMES: Record<string, [string, string]> = {
  workspaces: ["Finished job folders", "Files left by jobs that ended."],
  snapshots: ["Change snapshots", "Left over from jobs that were interrupted."],
  "box-packages": ["Linux box downloads", "Package files apt, npm and pip can download again."],
  "box-tmp": ["Linux box temp files", "The box's /tmp."],
  "app-cache": ["App cache", "Temporary files kept by this app."],
};

/** The rows for a worker answer plus the app's own cache. Never throws on odd input. */
export function storageRows(scan: StorageScan): Row[] {
  const rows: Row[] = [];
  try {
    const parsed = scan.json ? (JSON.parse(scan.json) as { items?: { kind: string; mb: number; in_use?: boolean }[] }) : {};
    for (const i of parsed.items ?? []) {
      const [name, what] = NAMES[i.kind] ?? [i.kind, ""];
      rows.push({ kind: i.kind, name, what, mb: i.mb, inUse: i.in_use ? "A job is using the Linux box right now." : null });
    }
  } catch {
    // An unreadable answer shows only the app cache.
  }
  const [name, what] = NAMES["app-cache"];
  rows.push({ kind: "app-cache", name, what, mb: scan.appCacheMb, inUse: scan.appCacheInUse ? "A job is running." : null });
  return rows;
}

/** What Mitochondria keeps on this phone, with a Clear button per row. */
export function StorageCard({ card, label }: { card: ViewStyle; label: object }) {
  const t = useTheme();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const refresh = useCallback(() => {
    MitoWorker?.cleanPreview().then((s) => setRows(storageRows(s))).catch(() => setRows([]));
  }, []);
  useEffect(refresh, [refresh]);

  const run = (kinds: string[], mb: number) => {
    Alert.alert("Clear this?", `This frees about ${mb} MB. Nothing you installed or any running job is touched.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Clear",
        style: "destructive",
        onPress: () => {
          setBusy(true);
          MitoWorker?.clean(kinds)
            .then((s) => {
              let freed = s.appCacheFreedMb;
              try {
                freed += (JSON.parse(s.json) as { freed_mb?: number }).freed_mb ?? 0;
              } catch {
                // keep what the app cache freed
              }
              setNote(`Freed ${freed} MB`);
              refresh();
            })
            .catch((e: Error) => setNote(`Couldn't clear: ${e.message}`))
            .finally(() => setBusy(false));
        },
      },
    ]);
  };

  if (!MitoWorker) return null;
  const clearable = (rows ?? []).filter((r) => !r.inUse && r.mb > 0);
  const total = clearable.reduce((n, r) => n + r.mb, 0);

  return (
    <View style={card}>
      <Text style={label}>Storage</Text>
      {rows === null ? <Text style={{ color: t.muted, fontSize: 13 }}>Measuring…</Text> : null}
      {(rows ?? []).map((r) => (
        <View key={r.kind} style={{ flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 12 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: t.text, fontSize: 15 }}>{r.name} · {r.mb} MB</Text>
            <Text style={{ color: t.muted, fontSize: 12 }}>{r.inUse ?? r.what}</Text>
          </View>
          <View style={{ width: 84 }}>
            <Button title="Clear" disabled={busy || !!r.inUse || r.mb === 0} onPress={() => run([r.kind], r.mb)} />
          </View>
        </View>
      ))}
      {rows ? (
        <Button
          title={total > 0 ? `Clear all caches (${total} MB)` : "Clear all caches"}
          disabled={busy || total === 0}
          onPress={() => run(clearable.map((r) => r.kind), total)}
        />
      ) : null}
      {note ? <Text style={{ color: t.muted, fontSize: 13, marginTop: 8 }}>{note}</Text> : null}
      <Text style={{ color: t.muted, fontSize: 12, marginTop: 8 }}>
        Things you installed in the Linux box, like Claude Code, stay. Remove the box to delete them.
      </Text>
    </View>
  );
}
