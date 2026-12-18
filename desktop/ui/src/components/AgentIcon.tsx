import claude from "@lobehub/icons-static-svg/icons/claudecode-color.svg?raw";
import codex from "@lobehub/icons-static-svg/icons/codex-color.svg?raw";
import gemini from "@lobehub/icons-static-svg/icons/gemini-color.svg?raw";
import opencode from "@lobehub/icons-static-svg/icons/opencode.svg?raw";
import { useId } from "react";
import { agentName } from "../lib/format";

// Brand marks from @lobehub/icons-static-svg (MIT), in their own colours.
// OpenCode's mark is black and white, so it uses currentColor and follows the
// theme. Colour marks carry gradient ids; each instance gets its own suffix so
// two icons on one page never share a definition.
const clean = (svg: string) => svg.replace(/<title>.*?<\/title>/, "").replace(/ height="1em"| width="1em"| style="[^"]*"/g, "");
const MARKS: Record<string, string> = { claude: clean(claude), codex: clean(codex), gemini: clean(gemini), opencode: clean(opencode) };

// Agents without a published mark get a monogram tinted in their own colour.
const TINT: Record<string, string> = { aider: "#22a55a" };

export function AgentIcon({ agent, size = 16, className = "" }: { agent: string; size?: number; className?: string }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const svg = MARKS[agent];
  if (svg) {
    const html = svg.replace(/id="([^"]+)"/g, `id="$1-${uid}"`).replace(/url\(#([^)]+)\)/g, `url(#$1-${uid})`);
    return (
      <span
        role="img"
        aria-label={agentName(agent)}
        className={`inline-flex shrink-0 [&>svg]:size-full ${className}`}
        style={{ width: size, height: size }}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  }
  const tint = TINT[agent];
  return (
    <span
      aria-label={agentName(agent)}
      className={`inline-flex shrink-0 items-center justify-center rounded-[4px] font-semibold uppercase leading-none ${tint ? "" : "border border-line-strong"} ${className}`}
      style={{
        width: size, height: size, fontSize: Math.max(8, size * 0.55),
        ...(tint ? { color: tint, background: `color-mix(in srgb, ${tint} 16%, transparent)`, boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${tint} 40%, transparent)` } : {}),
      }}
    >
      {agent.slice(0, 1)}
    </span>
  );
}
