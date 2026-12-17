import claude from "@lobehub/icons-static-svg/icons/claudecode.svg";
import codex from "@lobehub/icons-static-svg/icons/codex.svg";
import gemini from "@lobehub/icons-static-svg/icons/gemini.svg";
import opencode from "@lobehub/icons-static-svg/icons/opencode.svg";
import { agentName } from "../lib/format";

// Brand marks from @lobehub/icons-static-svg (MIT), drawn as a mask so they
// take the text colour in light and dark. Aider has no mark there, so it and
// any unknown agent get a monogram.
const MARKS: Record<string, string> = { claude, codex, gemini, opencode };

export function AgentIcon({ agent, size = 16, className = "" }: { agent: string; size?: number; className?: string }) {
  const src = MARKS[agent];
  if (src) {
    return (
      <span
        role="img"
        aria-label={agentName(agent)}
        className={`inline-block shrink-0 bg-current ${className}`}
        style={{ width: size, height: size, maskImage: `url(${src})`, WebkitMaskImage: `url(${src})`, maskSize: "contain", WebkitMaskSize: "contain", maskRepeat: "no-repeat", WebkitMaskRepeat: "no-repeat", maskPosition: "center", WebkitMaskPosition: "center" }}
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
