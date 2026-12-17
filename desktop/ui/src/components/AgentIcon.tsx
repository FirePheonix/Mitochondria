import claude from "@lobehub/icons-static-svg/icons/claudecode.svg?raw";
import codex from "@lobehub/icons-static-svg/icons/codex.svg?raw";
import gemini from "@lobehub/icons-static-svg/icons/gemini.svg?raw";
import opencode from "@lobehub/icons-static-svg/icons/opencode.svg?raw";
import { agentName } from "../lib/format";

// Brand marks from @lobehub/icons-static-svg (MIT). They are single-colour
// (currentColor), so they follow the text colour in light and dark. Aider has
// no mark there, so it and any unknown agent get a monogram.
const clean = (svg: string) => svg.replace(/<title>.*?<\/title>/, "").replace(/ height="1em"| width="1em"| style="[^"]*"/g, "");
const MARKS: Record<string, string> = { claude: clean(claude), codex: clean(codex), gemini: clean(gemini), opencode: clean(opencode) };

export function AgentIcon({ agent, size = 16, className = "" }: { agent: string; size?: number; className?: string }) {
  const svg = MARKS[agent];
  if (svg) {
    return (
      <span
        role="img"
        aria-label={agentName(agent)}
        className={`inline-flex shrink-0 [&>svg]:size-full ${className}`}
        style={{ width: size, height: size }}
        dangerouslySetInnerHTML={{ __html: svg }}
      />
    );
  }
  return (
    <span
      aria-label={agentName(agent)}
      className={`inline-flex shrink-0 items-center justify-center rounded-[4px] border border-line-strong font-semibold uppercase leading-none ${className}`}
      style={{ width: size, height: size, fontSize: Math.max(8, size * 0.55) }}
    >
      {agent.slice(0, 1)}
    </span>
  );
}
