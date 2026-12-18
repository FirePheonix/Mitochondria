import type { ReactNode } from "react";
import { AgentMark, type AgentKey } from "./agent-mark";
import { Android, Apple, Linux, Windows } from "./icons";

/* A still of the desktop app's Terminals page in grid view: real terminals
   on three devices, plus an agent that was already running, watched. */

type Pane = {
  agent: AgentKey | "shell";
  title: string;
  device: string;
  os: "windows" | "mac" | "linux" | "android";
  path?: string;
  mem: string;
  watching?: boolean;
  body: ReactNode;
};

const OS = { windows: Windows, mac: Apple, linux: Linux, android: Android };

const dim = "text-[#6f6f76]";
const hi = "text-[#ededf0]";
const ok = "text-[#5fbf8a]";
const coral = "text-[#e08a64]";

const PANES: Pane[] = [
  {
    agent: "claude",
    title: "Claude Code",
    device: "desktop",
    os: "windows",
    path: "D:\\projects\\api",
    mem: "610 MB",
    body: (
      <>
        <span className={coral}>✻</span> <span className={hi}>Claude Code</span> <span className={dim}>D:\projects\api</span>
        {"\n\n"}
        <span className={dim}>&gt;</span> make the retry test stop flaking{"\n\n"}
        <span className={coral}>●</span> I&apos;ll look at how the test reads the clock.{"\n"}
        <span className={ok}>●</span> <span className={hi}>Update</span>(src/retry.rs){"\n"}
        <span className={dim}>  ⎿ 2 additions, 1 removal</span>
        {"\n"}
        <span className={ok}>●</span> <span className={hi}>Bash</span>(cargo test retry){"\n"}
        <span className={dim}>  ⎿ test result: ok. 12 passed</span>
        {"\n\n"}
        <span className={dim}>&gt;</span> <span className="caret">▌</span>
      </>
    ),
  },
  {
    agent: "codex",
    title: "Codex",
    device: "macbook",
    os: "mac",
    path: "~/code/web",
    mem: "540 MB",
    body: (
      <>
        <span className={hi}>›</span> add a dark mode toggle to settings{"\n\n"}
        <span className={dim}>• Explored</span>
        {"\n"}
        <span className={dim}>  └ Read settings.tsx, theme.ts</span>
        {"\n"}
        <span className={dim}>• Edited</span> src/settings.tsx <span className={ok}>+24</span> <span className="text-[#e0605a]">-3</span>
        {"\n"}
        <span className={dim}>• Ran</span> npm test{"\n"}
        <span className={dim}>  └ 48 passed</span>
        {"\n\n"}
        Added the toggle and saved the choice per user.{"\n\n"}
        <span className={hi}>›</span> <span className="caret">▌</span>
      </>
    ),
  },
  {
    agent: "shell",
    title: "Shell",
    device: "build-box",
    os: "linux",
    mem: "48 MB",
    body: (
      <>
        <span className={ok}>dev@build-box</span>:<span className="text-[#7aa2f7]">~/api</span>$ cargo build --release{"\n"}
        {"   "}Compiling api v0.4.0{"\n"}
        {"    "}<span className={ok}>Finished</span> release in 41.8s{"\n"}
        <span className={ok}>dev@build-box</span>:<span className="text-[#7aa2f7]">~/api</span>$ <span className="caret">▌</span>
      </>
    ),
  },
  {
    agent: "gemini",
    title: "Gemini",
    device: "pixel-8",
    os: "android",
    mem: "700 MB",
    watching: true,
    body: (
      <>
        <span className={dim}>Write the setup guide for Android</span>
        {"\n\n"}
        <span className={hi}>✦</span> Reading docs/linux-box.md{"\n"}
        <span className={hi}>✦</span> Drafting docs/android.md{"\n"}
        <span className={dim}>  ⎿ 3 sections so far</span>
        {"\n"}
        <span className={hi}>✦</span> Checking each command on the phone
      </>
    ),
  },
];

function PaneView({ p }: { p: Pane }) {
  const Os = OS[p.os];
  return (
    <div className="flex min-w-0 flex-col overflow-hidden rounded-[10px] bg-[#0c0c0d] shadow-[0_0_0_1px_rgb(255_255_255/.08)]">
      <div className="flex h-9 items-center gap-2 border-b border-white/[.06] px-3 text-[12px] text-[#9a9aa1]">
        {p.agent === "shell" ? (
          <span className="grid size-4 place-items-center rounded-[4px] border border-white/25 font-mono text-[8px] text-[#ddd]">&gt;_</span>
        ) : (
          <AgentMark agent={p.agent} size={15} className="text-[#ededf0]" />
        )}
        <span className="font-medium text-[#ededf0]">{p.title}</span>
        <span className="text-[#5f5f66]">on</span>
        <Os className="size-3.5 text-[#c9c9ce]" />
        <span className="truncate">{p.device}</span>
        {p.watching && <span className="rounded-full bg-white/[.06] px-2 py-px text-[11px]">watching</span>}
        <span className="ml-auto flex items-center gap-1.5 whitespace-nowrap">
          <span className="pulse size-1.5 rounded-full bg-[#5fbf8a]" /> Running
          <span className="font-mono text-[11px] text-[#5f5f66]">{p.mem}</span>
        </span>
      </div>
      <pre className="m-0 flex-1 overflow-hidden px-3.5 py-3 font-mono text-[11.5px] leading-[1.55] whitespace-pre-wrap text-[#c9c9ce]">{p.body}</pre>
    </div>
  );
}

export function TerminalsShowcase() {
  return (
    <div className="win reveal mx-auto max-w-[1040px] bg-[#09090a]! text-left">
      <div className="win-bar justify-between">
        <span>Terminals</span>
        <span className="flex items-center gap-1 text-[11px]">
          <span className="rounded-md px-2 py-0.5">Tabs</span>
          <span className="rounded-md bg-white/[.08] px-2 py-0.5 text-[#ededf0]">Grid</span>
        </span>
      </div>
      <div className="grid gap-2.5 p-2.5 md:grid-cols-2 md:[grid-auto-rows:250px]">
        {PANES.map((p) => (
          <PaneView key={p.title} p={p} />
        ))}
      </div>
    </div>
  );
}
