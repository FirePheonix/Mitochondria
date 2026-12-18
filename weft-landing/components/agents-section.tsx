import { Arrow } from "./icons";

/* Agents Mitochondria runs. "built in" ones Mitochondria knows by name (mito agent claude …,
   sessions and summaries); any other CLI runs as a command (mito run). Marks
   from @lobehub/icons-static-svg (MIT); single-colour ones are drawn as a
   mask so they follow the theme. */

type Kind = "built in" | "any cli" | "soon";
type Agent = { name: string; by: string; line: string; kind: Kind; logo?: string; mono?: boolean };

const AGENTS: Agent[] = [
  { name: "Claude Code", by: "Anthropic", line: "Pick up a finished session where it left off", kind: "built in", logo: "claudecode-color" },
  { name: "Codex", by: "OpenAI", line: "Runs codex exec, streams back every step", kind: "built in", logo: "codex-color" },
  { name: "Gemini CLI", by: "Google", line: "Prompted headless, watched from your laptop", kind: "built in", logo: "gemini-color" },
  { name: "OpenCode", by: "SST", line: "opencode run, on any device you pair", kind: "built in", logo: "opencode", mono: true },
  { name: "Antigravity", by: "Google", line: "Agent-first IDE. Remote runs are on the way", kind: "soon", logo: "antigravity-color" },
  { name: "Cursor CLI", by: "Anysphere", line: "cursor-agent, away from your editor's RAM", kind: "any cli", logo: "cursor", mono: true },
];

const TAG: Record<Kind, string> = { "built in": "built in", "any cli": "mito run", soon: "soon" };

function Logo({ a }: { a: Agent }) {
  const url = `/agents/${a.logo}.svg`;
  if (a.mono) return <span className="block size-[18px] bg-[var(--hi)]" style={{ mask: `url(${url}) center/contain no-repeat`, WebkitMask: `url(${url}) center/contain no-repeat` }} />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt="" width={18} height={18} className="size-[18px]" />;
}

function Card({ a }: { a: Agent }) {
  return (
    <div className="ag-card">
      <div className="flex items-start justify-between">
        <span className="ag-tile">
          <Logo a={a} />
        </span>
        <span className={`ag-tag ${a.kind === "built in" ? "on" : ""}`}>{TAG[a.kind]}</span>
      </div>
      <p className="mt-4 text-[15px] font-medium text-hi">{a.name}</p>
      <p className="mt-1 text-[13px] leading-[1.45] text-mut">{a.line}</p>
    </div>
  );
}

/* An agent's own session: it calls mito, and a cell it started writes back. */
type Line = ["cmd" | "ok" | "you" | "tool" | "mail" | "done", string, string?];

const LINES: Line[] = [
  ["cmd", "mito mcp install"],
  ["ok", "claude, codex, gemini, opencode: mito added"],
  ["you", "Fix the failing tests on my machines"],
  ["tool", "mito_devices", "desktop 20G · macbook 9G · pixel 3G"],
  ["tool", "mito_spawn_agent", "claude on desktop · auth tests"],
  ["tool", "mito_spawn_agent", "codex on macbook · API tests"],
  ["mail", "desktop:", "snapshot or fixture?"],
  ["tool", "mito_send", "desktop · \"The fixture.\""],
  ["done", "2 agents done · 7 files changed · patches back"],
];

function Row({ l, first }: { l: Line; first: boolean }) {
  const [k, a, b] = l;
  const gap = first ? "" : k === "cmd" || k === "you" ? "pt-2" : "";
  if (k === "cmd")
    return (
      <p className={`text-hi ${gap}`}>
        <span className="text-faint">$ </span>
        {a}
      </p>
    );
  if (k === "you")
    return (
      <p className={`text-hi ${gap}`}>
        <span className="text-faint">&gt; </span>
        {a}
      </p>
    );
  if (k === "tool")
    return (
      <p className="text-mut">
        <span className="text-[#d97757]">⏺ </span>
        <span className="text-hi">{a}</span> <span className="text-faint">{b}</span>
      </p>
    );
  if (k === "mail")
    return (
      <p className="text-mut">
        <span className="text-[#5b9cf5]">✉ </span>
        <span className="text-hi">{a}</span> {b}
      </p>
    );
  return (
    <p className="text-mut">
      <span className="text-[#34c77b]">✓ </span>
      {a}
    </p>
  );
}

const DEVICES: [string, number, string][] = [
  ["your laptop", 34, "orchestrator"],
  ["desktop", 46, "claude"],
  ["macbook", 41, "codex"],
  ["pixel-8", 18, "free"],
];

export function AgentsSection() {
  return (
    <section id="agents" className="rule scroll-mt-16">
      <div className="grid gap-4 p-4 sm:p-6 lg:grid-cols-[1.25fr_1fr]">
        <div className="reveal ag-panel">
          <h2 className="text-[clamp(22px,2.2vw,27px)] font-medium text-hi">Bring the agents you already use</h2>
          <p className="mt-2.5 max-w-[560px] text-[16px] leading-[1.6] text-mut">
            Claude Code, Codex, Gemini and OpenCode are built in. Anything else with a command line runs too, on whichever of your machines has the room.
          </p>
          <a href="#developers" className="mt-5 inline-flex items-center gap-1.5 text-[16px] text-hi hover:opacity-70">
            See how agents run <Arrow />
          </a>
          <div className="mt-8 grid grid-cols-2 gap-3 md:grid-cols-3">
            {AGENTS.map((a) => (
              <Card key={a.name} a={a} />
            ))}
          </div>
        </div>

        <div className="reveal ag-panel flex flex-col">
          <h2 className="text-[clamp(22px,2.2vw,27px)] font-medium text-hi">Your agent calls mito</h2>
          <p className="mt-2.5 max-w-[460px] text-[16px] leading-[1.6] text-mut">
            One command adds mito to the agents you use. Then your agent hands work to your other machines itself, and the agents it starts can write back.
          </p>
          <a href="#get-started" className="mt-5 inline-flex items-center gap-1.5 text-[16px] text-hi hover:opacity-70">
            Get started <Arrow />
          </a>
          <div className="ag-term mt-8 flex flex-1 flex-col">
            <div className="flex items-center gap-2 border-b border-[var(--line)] px-4 py-3">
              <span className="size-2 rounded-full bg-[#34c77b]" />
              <span className="text-[13px] text-hi">claude</span>
              <span className="text-[13px] text-faint">· your laptop</span>
              <span className="ml-auto rounded-md bg-[var(--chip-2)] px-2 py-0.5 font-mono text-[11px] text-mut">2 cells</span>
            </div>
            <div className="space-y-1.5 px-4 py-4 font-mono text-[12.5px] leading-[1.6] max-sm:px-3.5 max-sm:text-[11.5px]">
              {LINES.map((l, i) => (
                <Row key={i} l={l} first={i === 0} />
              ))}
              <p className="pt-2 text-hi">
                <span className="text-faint">$ </span>
                <span className="inline-block h-[1.1em] w-[0.55em] translate-y-[0.2em] animate-pulse bg-[var(--hi)]" />
              </p>
            </div>
            <div className="mt-auto space-y-3 border-t border-[var(--line)] px-4 py-4">
              {DEVICES.map(([name, pct, what]) => (
                <div key={name} className="grid grid-cols-[96px_1fr_auto] items-center gap-3 text-[12.5px]">
                  <span className="text-hi">{name}</span>
                  <span className="h-1.5 overflow-hidden rounded-full bg-[var(--chip-2)]">
                    <span className="block h-full rounded-full bg-[var(--hi)]" style={{ width: `${pct}%` }} />
                  </span>
                  <span className="w-[86px] text-right font-mono text-[11px] tracking-normal text-faint">{what}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
