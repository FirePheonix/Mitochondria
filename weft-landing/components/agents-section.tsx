import { Arrow } from "./icons";

/* Agents Weft runs. "built in" ones Weft knows by name (weft agent claude …,
   sessions and summaries); any other CLI runs as a command (weft run). Marks
   from @lobehub/icons-static-svg (MIT); single-colour ones are drawn as a
   mask so they follow the theme. */

type Kind = "built in" | "any cli" | "soon";
type Agent = { name: string; by: string; line: string; kind: Kind; logo?: string; mono?: boolean; letter?: string };

const AGENTS: Agent[] = [
  { name: "Claude Code", by: "Anthropic", line: "Sessions resume on whichever machine has room", kind: "built in", logo: "claudecode-color" },
  { name: "Codex", by: "OpenAI", line: "Runs codex exec, streams back every step", kind: "built in", logo: "codex-color" },
  { name: "Gemini CLI", by: "Google", line: "Prompted headless, watched from your laptop", kind: "built in", logo: "gemini-color" },
  { name: "OpenCode", by: "SST", line: "opencode run, on any device you pair", kind: "built in", logo: "opencode", mono: true },
  { name: "Aider", by: "Open source", line: "Pair-programs in a git workspace of its own", kind: "built in", letter: "A" },
  { name: "Antigravity", by: "Google", line: "Agent-first IDE. Remote runs are on the way", kind: "soon", logo: "antigravity-color" },
  { name: "Grok", by: "xAI", line: "Any terminal agent runs as a command", kind: "any cli", logo: "grok", mono: true },
  { name: "Hermes Agent", by: "Nous Research", line: "Interactive in a real terminal you can type into", kind: "any cli", logo: "hermesagent", mono: true },
  { name: "Qwen Code", by: "Alibaba", line: "Give it the spare desktop's memory", kind: "any cli", logo: "qwen-color" },
  { name: "Kimi CLI", by: "Moonshot", line: "Run it on the phone's Linux box", kind: "any cli", logo: "kimi", mono: true },
  { name: "Cursor CLI", by: "Anysphere", line: "cursor-agent, away from your editor's RAM", kind: "any cli", logo: "cursor", mono: true },
  { name: "Goose", by: "Block", line: "Long jobs survive your laptop's lid closing", kind: "any cli", logo: "goose", mono: true },
];

const TAG: Record<Kind, string> = { "built in": "built in", "any cli": "weft run", soon: "soon" };

function Logo({ a }: { a: Agent }) {
  if (a.letter) return <span className="text-[15px] font-semibold text-hi">{a.letter}</span>;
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

const LINES: [string, string][] = [
  ["cmd", 'weft agent claude "Fix the flaky login test"'],
  ["out", "placed on desktop · 20.6 GB free after placing"],
  ["cmd", 'weft agent codex -d macbook "Write the release notes"'],
  ["out", "placed on macbook · streaming"],
  ["cmd", "weft run --pty -d pixel-8 --linux-box hermes"],
  ["out", "terminal open on pixel-8 · type to talk to it"],
  ["cmd", "weft run -d desktop -- grok"],
  ["out", "placed on desktop · 2 agents running there"],
];

const DEVICES: [string, number, string][] = [
  ["your laptop", 34, "just you"],
  ["desktop", 46, "claude, grok"],
  ["macbook", 41, "codex"],
  ["pixel-8", 58, "hermes"],
];

export function AgentsSection() {
  return (
    <section id="agents" className="rule scroll-mt-16">
      <div className="grid gap-4 p-4 sm:p-6 lg:grid-cols-[1.25fr_1fr]">
        <div className="ag-panel">
          <h2 className="text-[clamp(22px,2.2vw,27px)] font-medium text-hi">Bring the agents you already use</h2>
          <p className="mt-2.5 max-w-[560px] text-[16px] leading-[1.6] text-mut">
            Claude Code, Codex, Gemini, OpenCode and Aider are built in. Anything else with a command line runs too, on whichever of your machines has the room.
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

        <div className="ag-panel flex flex-col">
          <h2 className="text-[clamp(22px,2.2vw,27px)] font-medium text-hi">Or run anything</h2>
          <p className="mt-2.5 max-w-[460px] text-[16px] leading-[1.6] text-mut">
            One line puts an agent on another machine. Weft picks the device with the most free memory, or the one you name.
          </p>
          <a href="#get-started" className="mt-5 inline-flex items-center gap-1.5 text-[16px] text-hi hover:opacity-70">
            Get started <Arrow />
          </a>
          <div className="ag-term mt-8 flex flex-1 flex-col">
            <div className="flex items-center gap-2 border-b border-[var(--line)] px-4 py-3">
              <span className="size-2 rounded-full bg-[#34c77b]" />
              <span className="text-[13px] text-hi">your laptop</span>
              <span className="text-[13px] text-faint">· 3 devices online</span>
              <span className="ml-auto rounded-md bg-[var(--chip-2)] px-2 py-0.5 font-mono text-[11px] text-mut">4 running</span>
            </div>
            <div className="space-y-1.5 px-4 py-4 font-mono text-[12.5px] leading-[1.6]">
              {LINES.map(([k, t], i) =>
                k === "cmd" ? (
                  <p key={i} className={`text-hi ${i ? "pt-2" : ""}`}>
                    <span className="text-faint">$ </span>
                    {t}
                  </p>
                ) : (
                  <p key={i} className="text-mut">
                    <span className="text-[#34c77b]">✓ </span>
                    {t}
                  </p>
                ),
              )}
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
