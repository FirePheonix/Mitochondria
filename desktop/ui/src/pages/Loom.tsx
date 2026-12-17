import { mountLoom } from "@shared/loom.js";
import { mountTerminal } from "@shared/terminal.js";
import { useEffect, useRef } from "react";
import { call } from "../lib/api";
import { PageHeader } from "../components/layout";

// Loom is the shared plain-JS view. It owns this element while it is shown and
// polls through `api` (no WebSocket here).
export function Loom() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const getJson = (path: string) => call("GET", path);
    const postJson = (path: string, body: unknown) => call("POST", path, body);
    const unmount = mountLoom(el, { getJson, mountTerminal: (node, job) => mountTerminal(node, { jobId: job.id, io: { getJson, postJson } }) });
    return () => { unmount(); el.replaceChildren(); };
  }, []);
  return (
    <>
      <PageHeader crumbs={["Loom"]}><span className="text-sm text-faint">Every agent on every device, as it works</span></PageHeader>
      <div ref={ref} className="loom-host min-h-0 flex-1 overflow-hidden" />
    </>
  );
}
