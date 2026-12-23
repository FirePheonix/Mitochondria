"use client";

import { useState } from "react";
import { Desktop, Gauge, Layers, Terminal } from "./icons";
import { AppDemo, type AppClip } from "./loom-demo";

const TABS = [
  {
    key: "jobs",
    label: "Jobs",
    Icon: Layers,
    title: "Every job, on the right machine.",
    body: "Commands and agents queue in one place. Each one lands on the device with the most room after placing it, and anything that can't run yet tells you why in plain words.",
  },
  {
    key: "loom",
    label: "Loom",
    Icon: Desktop,
    title: "See every agent, wherever it runs.",
    body: "A live tree of agents and the sub-agents they spawn, on every device, with each one's transcript as it works. On the desktop app, the web dashboard and your phone.",
  },
  {
    key: "term",
    label: "Terminals",
    Icon: Terminal,
    title: "A real terminal for any agent.",
    body: "Run Codex, Claude or any interactive tool in a real PTY. Watch it, type into it and resize it from any device, or attach from your shell with mito attach.",
  },
  {
    key: "mem",
    label: "Memory",
    Icon: Gauge,
    title: "You decide what each machine gives.",
    body: "Set how much RAM Mitochondria may use on each device, from any device. Watch per-job memory live. Lowering a limit never kills a job that's already running.",
  },
] as const;

type Key = (typeof TABS)[number]["key"];

/* Each tab is a page of the desktop app. */
const CLIP: Record<Key, AppClip> = { jobs: "jobs", loom: "loom", term: "terminals", mem: "devices" };

export function ProductTour() {
  const [tab, setTab] = useState<Key>("jobs");
  const i = TABS.findIndex((t) => t.key === tab);
  const next = () => setTab(TABS[(i + 1) % TABS.length].key);

  return (
    <div className="mx-auto max-w-[1180px]">
      <div className="win mx-auto grid max-w-[900px] grid-cols-2 gap-1 p-1 sm:grid-cols-4" role="tablist">
        {TABS.map((t) => {
          const on = t.key === tab;
          return (
            <button
              key={t.key}
              role="tab"
              aria-selected={on}
              onClick={() => setTab(t.key)}
              className={`relative overflow-hidden rounded-lg px-3 py-2.5 text-left transition-colors ${on ? "bg-chip-2" : "hover:bg-chip"}`}
            >
              <div className={`flex items-center gap-2 text-[13px] font-medium ${on ? "text-hi" : "text-mut"}`}>
                <t.Icon className="size-4" />
                {t.label}
              </div>
              {on && (
                <span
                  key={t.key}
                  onAnimationEnd={next}
                  className="absolute inset-x-3 bottom-0 h-px origin-left bg-hi"
                  style={{ animation: "fill 11s linear forwards" }}
                />
              )}
            </button>
          );
        })}
      </div>
      <div key={`p-${tab}`} className="rise mt-3">
        <AppDemo clip={CLIP[tab]} />
      </div>
      <p key={tab} className="rise mx-auto mt-5 max-w-xl text-center text-[13.5px] text-white/70 [[data-theme=light]_&]:text-black/60">
        <span className="text-white [[data-theme=light]_&]:text-black">{TABS[i].title}</span> {TABS[i].body}
      </p>
    </div>
  );
}
