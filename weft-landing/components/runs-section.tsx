import type { ReactNode } from "react";
import { Arrow } from "./icons";

/* Runs: the agents of one session talk to each other across devices, and
   the network carries on when the main machine goes away. */

const PEERS: [string, string, string, string][] = [
  ["orchestrator", "claude", "laptop", "alive"],
  ["j-4f2a", "claude", "desktop", "running"],
  ["j-91c0", "codex", "macbook", "running"],
  ["j-77be", "gemini", "pixel-8", "queued"],
];

const MAIL: [string, string, string][] = [
  ["j-91c0", "j-4f2a", "Which port does the auth mock listen on?"],
  ["j-4f2a", "j-91c0", "4010. It's in tests/mock.ts."],
  ["j-4f2a", "parent", "Done. 4 files changed, tests pass."],
];

const FAILOVER: [string, string, boolean][] = [
  ["14:02:10", "laptop lid closed", false],
  ["14:02:30", "desktop takes over · 3 devices reconnect", true],
  ["14:02:31", "2 cells keep running · messages wait", false],
  ["14:19:58", "laptop back · takes the desktop's copy", true],
  ["14:20:01", "desktop steps down · devices come home", false],
];

function Head({ title, children, href, cta }: { title: string; children: ReactNode; href: string; cta: string }) {
  return (
    <>
      <h2 className="text-[clamp(22px,2.2vw,27px)] font-medium text-hi">{title}</h2>
      <p className="mt-2.5 max-w-[520px] text-[16px] leading-[1.6] text-mut">{children}</p>
      <a href={href} className="mt-5 inline-flex items-center gap-1.5 text-[16px] text-hi hover:opacity-70">
        {cta} <Arrow />
      </a>
    </>
  );
}

function Bar({ left, right }: { left: string; right: string }) {
  return (
    <div className="flex items-center gap-2 border-b border-[var(--line)] px-4 py-3">
      <span className="size-2 rounded-full bg-[#34c77b]" />
      <span className="text-[13px] text-hi">{left}</span>
      <span className="ml-auto rounded-md bg-[var(--chip-2)] px-2 py-0.5 font-mono text-[11px] text-mut">{right}</span>
    </div>
  );
}

export function RunsSection() {
  return (
    <section id="runs" className="rule scroll-mt-16">
      <div className="grid gap-4 p-4 sm:p-6 lg:grid-cols-2">
        <div className="reveal ag-panel flex flex-col">
          <Head title="Agents that talk to each other" href="#developers" cta="The tools they get">
            Every agent your agent starts is a cell of its run. They see each other and message each other, on whichever device each one
            landed. If your session stops, another one adopts the run and carries on.
          </Head>
          <div className="ag-term mt-8 flex flex-1 flex-col">
            <Bar left="mito peers" right="run mcp-laptop" />
            <div className="space-y-1 px-4 pt-4 pb-3 font-mono text-[12px] leading-[1.6]">
              {PEERS.map(([id, agent, device, state]) => (
                <p key={id} className="grid grid-cols-[1.3fr_1fr_1fr_auto] gap-2 text-mut">
                  <span className="text-hi">{id}</span>
                  <span>{agent}</span>
                  <span>{device}</span>
                  <span className={state === "queued" ? "text-faint" : "text-[#34c77b]"}>{state}</span>
                </p>
              ))}
            </div>
            <div className="mt-auto space-y-2.5 border-t border-[var(--line)] px-4 py-4">
              {MAIL.map(([from, to, text], i) => (
                <div key={i} className={`flex ${i % 2 ? "justify-end" : ""}`}>
                  <div className="max-w-[85%] rounded-xl bg-[var(--chip-2)] px-3 py-2">
                    <p className="font-mono text-[10.5px] tracking-normal text-faint">
                      {from} → {to}
                    </p>
                    <p className="mt-0.5 text-[13px] leading-[1.45] text-hi">{text}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="reveal ag-panel flex flex-col">
          <Head title="Close the laptop. Work goes on." href="#faq" cta="How the standby works">
            Choose a standby, like your desktop. It keeps a copy of everything a few seconds old, and takes over 20 seconds after your
            laptop goes. When the laptop is back, it takes it all back.
          </Head>
          <div className="ag-term mt-8 flex flex-1 flex-col">
            <Bar left="mito standby desktop" right="standby ready" />
            <div className="px-4 py-3">
              {FAILOVER.map(([t, what, key], i) => (
                <div key={t} className={`grid grid-cols-[72px_1fr] gap-3 py-2.5 ${i ? "border-t border-[var(--line)]" : ""}`}>
                  <span className="font-mono text-[11.5px] leading-[1.6] tracking-normal text-faint">{t}</span>
                  <span className={`text-[13px] leading-[1.5] ${key ? "text-hi" : "text-mut"}`}>{what}</span>
                </div>
              ))}
            </div>
            <p className="mt-auto border-t border-[var(--line)] px-4 py-4 text-[12.5px] leading-[1.55] text-faint">
              Workers, the CLI and every agent&apos;s mito know where the standby is, so they follow it without you.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
