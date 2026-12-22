// Coding agents the phone can install into its Linux box. Each one is an npm
// package; Node comes from nodejs.org, pinned and checked, because the box's
// Ubuntu ships a Node too old for some of them.

export type AgentKind = "claude" | "codex" | "gemini" | "opencode";

export interface AgentOption {
  kind: AgentKind;
  title: string;
  pkg: string;
  bin: string;
  /** About how much the phone needs free while installing, in MB. */
  installMb: number;
}

export const AGENT_OPTIONS: AgentOption[] = [
  { kind: "claude", title: "Claude Code", pkg: "@anthropic-ai/claude-code", bin: "claude", installMb: 512 },
  { kind: "codex", title: "Codex", pkg: "@openai/codex", bin: "codex", installMb: 512 },
  { kind: "gemini", title: "Gemini CLI", pkg: "@google/gemini-cli", bin: "gemini", installMb: 768 },
  { kind: "opencode", title: "OpenCode", pkg: "opencode-ai", bin: "opencode", installMb: 512 },
];

export const NODE_VERSION = "v26.15.1";
/** sha256 of node-<version>-linux-<arch>.tar.gz, from nodejs.org's SHASUMS256.txt. */
export const NODE_SHA256: Record<"arm64" | "x64", string> = {
  arm64: "445cbe20f8dd106dabd470c81bcb0f7758684dac81dc2b68dffcb8af6de927b5",
  x64: "1866b4e5a0116e006cdffd40c32980429760613406df18fa5e8900efd0a662cd",
};

export function agentOption(kind: string): AgentOption | undefined {
  return AGENT_OPTIONS.find((a) => a.kind === kind);
}

/** The shell script, run inside the box, that installs one agent. */
export function installScript(kind: AgentKind): string {
  const a = agentOption(kind);
  if (!a) throw new Error(`unknown agent ${kind}`);
  return [
    "set -e",
    "export DEBIAN_FRONTEND=noninteractive NPM_CONFIG_UPDATE_NOTIFIER=false",
    `step() { printf '\\n== %s\\n' "$1"; }`,
    `NODE_V=${NODE_VERSION}`,
    'case "$(uname -m)" in',
    `  aarch64|arm64) NA=arm64; SUM=${NODE_SHA256.arm64} ;;`,
    `  x86_64|amd64) NA=x64; SUM=${NODE_SHA256.x64} ;;`,
    '  *) echo "This phone\'s processor ($(uname -m)) isn\'t supported."; exit 1 ;;',
    "esac",
    // Node needs libatomic, which Ubuntu's minimal base leaves out.
    "if ! command -v curl >/dev/null 2>&1 || ! command -v git >/dev/null 2>&1 || ! dpkg -s libatomic1 >/dev/null 2>&1; then",
    '  step "Getting curl, git and what Node needs"',
    "  apt-get update -q",
    "  apt-get install -y -q --no-install-recommends ca-certificates curl git libatomic1",
    "fi",
    'if [ "$(node -v 2>/dev/null)" != "$NODE_V" ]; then',
    '  step "Installing Node $NODE_V"',
    "  f=/tmp/node-$NODE_V.tar.gz",
    '  curl -fsSL "https://nodejs.org/dist/$NODE_V/node-$NODE_V-linux-$NA.tar.gz" -o "$f"',
    '  echo "$SUM  $f" | sha256sum -c -',
    "  tar -xzf \"$f\" -C /usr/local --strip-components=1 --no-same-owner --exclude='*.md' --exclude=LICENSE",
    '  rm -f "$f"',
    "fi",
    `step "Installing ${a.title}"`,
    // npm by its real path: Node finds its main module with realpath, which
    // stumbles over symlinks under a proot that doesn't fix their size.
    `node /usr/local/lib/node_modules/npm/bin/npm-cli.js install -g --no-fund --no-audit --loglevel=error ${a.pkg}`,
    `step "${a.title} is installed"`,
    `${a.bin} --version`,
  ].join("\n");
}
