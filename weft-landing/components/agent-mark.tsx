/* Agent marks in their own colours (public/agents, from @lobehub/icons-static-svg,
   MIT). OpenCode's mark is black and white, so it is drawn inline in
   currentColor and follows the theme. */

export type AgentKey = "claude" | "codex" | "gemini" | "antigravity" | "opencode";

export const AGENT_NAME: Record<AgentKey, string> = {
  claude: "Claude Code",
  codex: "Codex",
  gemini: "Gemini",
  antigravity: "Antigravity",
  opencode: "OpenCode",
};

const FILE: Partial<Record<AgentKey, string>> = {
  claude: "/agents/claudecode-color.svg",
  codex: "/agents/codex-color.svg",
  gemini: "/agents/gemini-color.svg",
  antigravity: "/agents/antigravity-color.svg",
};

export function AgentMark({ agent, size = 16, className = "" }: { agent: AgentKey; size?: number | string; className?: string }) {
  const src = FILE[agent];
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" width={typeof size === "number" ? size : undefined} height={typeof size === "number" ? size : undefined} style={{ width: size, height: size }} className={`inline-block shrink-0 ${className}`} />;
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" fillRule="evenodd" aria-hidden className={`shrink-0 ${className}`}>
      <path d="M16 6H8v12h8V6zm4 16H4V2h16v20z" />
    </svg>
  );
}

/** An agent named inline in running text: mark plus name on a soft chip. */
export function AgentChip({ agent }: { agent: AgentKey }) {
  return (
    <span className="agent-chip" data-agent={agent}>
      <AgentMark agent={agent} size={16} />
      {AGENT_NAME[agent]}
    </span>
  );
}
