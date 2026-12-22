import { execFile } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

/* Connecting this computer's coding agents (Claude Code, Codex, Gemini CLI,
   OpenCode) to Mitochondria, so they can hand work to your devices through its
   MCP server. Two things make that work:

   1. each agent's settings name the `mito mcp` server: `mito mcp install`
      does that, touching nothing else in those files;
   2. the `mito` command is logged in to this network (~/.mito/cli.json),
      because that's where `mito mcp` reads its address and token. A login to
      a different network is never overwritten. */

export type AgentState = 'connected' | 'ready' | 'missing' | 'failed';
export type AgentLine = { agent: string; state: AgentState; detail: string };

const norm = (u: string) => u.trim().replace(/\/+$/, '').replace('://localhost', '://127.0.0.1').toLowerCase();

/** What to write to the CLI's login file (null: leave it), and anything to tell the person. */
export function cliLogin(existing: string | null, net: { url: string; token: string }): { write: string | null; note?: string } {
  let cur: { url?: string; token?: string; fallbacks?: string[] } | null = null;
  try {
    cur = existing ? JSON.parse(existing) : null;
  } catch {
    cur = null;
  }
  const fresh = () => JSON.stringify({ url: net.url, token: net.token, ...(cur?.fallbacks?.length ? { fallbacks: cur.fallbacks } : {}) }, null, 2);
  if (!cur || !cur.token || !cur.url) return { write: JSON.stringify({ url: net.url, token: net.token }, null, 2) };
  if (norm(cur.url) === norm(net.url)) return cur.token === net.token ? { write: null } : { write: fresh() };
  return { write: null, note: `The mito command on this computer is logged in to another network (${cur.url}), so agents here will use that one. Run mito logout there to switch.` };
}

/** One entry per agent from `mito mcp install`'s lines ("<agent>: <what happened>"). */
export function readInstall(lines: string[]): AgentLine[] {
  return lines
    .map((l) => l.match(/^(\w+):\s*(.*)$/))
    .filter((m): m is RegExpMatchArray => !!m)
    .map(([, agent, detail]) => ({
      agent,
      detail,
      state: /^not installed/.test(detail) ? 'missing'
        : /^(added|already set up)/.test(detail) ? 'connected'
        : /^would /.test(detail) ? 'ready'
        : 'failed',
    }));
}

const run = (bin: string, args: string[]) =>
  new Promise<string>((resolve, reject) =>
    execFile(bin, args, { windowsHide: true, timeout: 60_000 }, (err, stdout, stderr) => (err ? reject(new Error((stderr || err.message).trim())) : resolve(stdout))),
  );

/** The agents on this computer, and whether each could be connected (nothing changes). */
export async function agentsStatus(mito: string): Promise<{ agents: AgentLine[]; mito: string }> {
  return { agents: readInstall((await run(mito, ['mcp', 'install', '--dry-run'])).split(/\r?\n/)), mito };
}

/** Log the mito command in to this network (if it isn't on another), then add the MCP server to every agent here. */
export async function agentsConnect(mito: string, dataDir: string): Promise<{ agents: AgentLine[]; note?: string; mito: string }> {
  const app = JSON.parse(fs.readFileSync(path.join(dataDir, 'app.json'), 'utf8')) as { url?: string | null; token?: string | null };
  if (!app.url || !app.token) throw new Error('This computer is not in a network yet.');
  const file = path.join(os.homedir(), '.mito', 'cli.json');
  const existing = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  const login = cliLogin(existing, { url: app.url, token: app.token });
  if (login.write) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, login.write, { mode: 0o600 });
  }
  const agents = readInstall((await run(mito, ['mcp', 'install'])).split(/\r?\n/));
  return { agents, note: login.note, mito };
}
