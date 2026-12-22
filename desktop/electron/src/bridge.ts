import { ipcMain, shell } from 'electron';
import { allowedSignInUrl, allowedUrl } from './allow';
import { agentsConnect, agentsStatus } from './agents';
import { control } from './control';
import { findMito } from './daemon';
import { dataDir } from './paths';
import { ENTRY } from './protocol';

export const COMMANDS = ['state', 'host_here', 'join', 'leave', 'set_sharing', 'api', 'autostart_get', 'autostart_set', 'open_url', 'open_sign_in', 'window_theme', 'agents_status', 'agents_connect'] as const;

/** Set by main: repaint the window's caption buttons for the page's theme. */
let themeHook: ((dark: boolean) => void) | null = null;
export const onWindowTheme = (fn: (dark: boolean) => void) => { themeHook = fn; };
type Cmd = (typeof COMMANDS)[number];

type Args = Record<string, unknown>;

const mitoOrThrow = () => {
  const m = findMito();
  if (!m) throw new Error('the mito command was not found next to the app');
  return m;
};

const enabled = (v: unknown): boolean => !!v && typeof v === 'object' && (v as { enabled?: unknown }).enabled === true;

const handlers: Record<Cmd, (a: Args) => Promise<unknown>> = {
  state: () => control('GET', '/control/state'),
  host_here: (a) => control('POST', '/control/host', a),
  join: (a) => control('POST', '/control/join', a),
  leave: () => control('POST', '/control/leave', {}),
  set_sharing: (a) => control('POST', '/control/sharing', a),
  api: (a) => control('POST', '/control/api', a),
  autostart_get: async () => enabled(await control('GET', '/control/service')),
  autostart_set: async (a) => enabled(await control('POST', '/control/service', { enabled: a.enabled === true })),
  open_url: async (a) => {
    const url = a.url;
    if (typeof url !== 'string' || !allowedUrl(url)) throw new Error("only links to Mitochondria's repository can be opened");
    await shell.openExternal(url);
    return null;
  },
  // An agent's sign-in page, from a sign-in terminal on another device.
  open_sign_in: async (a) => {
    const url = a.url;
    if (typeof url !== 'string' || !allowedSignInUrl(url)) throw new Error('that is not an agent sign-in page');
    await shell.openExternal(url);
    return null;
  },
  // This computer's coding agents and Mitochondria's MCP server (see agents.ts).
  agents_status: async () => agentsStatus(mitoOrThrow()),
  agents_connect: async () => agentsConnect(mitoOrThrow(), dataDir()),
  window_theme: async (a) => {
    themeHook?.(a.dark === true);
    return null;
  },
};

/** Run one command; used by the IPC handler and by `--smoke`. */
export async function invoke(cmd: unknown, args: unknown): Promise<unknown> {
  if (typeof cmd !== 'string' || !(COMMANDS as readonly string[]).includes(cmd)) throw new Error(`unknown command: ${String(cmd)}`);
  const a: Args = args && typeof args === 'object' && !Array.isArray(args) ? (args as Args) : {};
  return handlers[cmd as Cmd](a);
}

export function registerBridge(): void {
  ipcMain.handle('mito:invoke', async (event, cmd: unknown, args: unknown) => {
    // Only our own pages may call the bridge.
    const from = event.senderFrame?.url ?? '';
    if (!from.startsWith(ENTRY)) return { ok: false, error: 'forbidden' };
    try {
      return { ok: true, value: await invoke(cmd, args) };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  });
}
