import { contextBridge, ipcRenderer } from 'electron';

const COMMANDS = new Set(['state', 'host_here', 'join', 'leave', 'set_sharing', 'api', 'autostart_get', 'autostart_set', 'open_url', 'window_theme', 'account_get', 'account_sign_in', 'account_sign_out']);

contextBridge.exposeInMainWorld('weft', {
  /** Same names and argument shapes as the Tauri commands. Rejects with a string, like Tauri does. */
  invoke: async (cmd: string, args?: object): Promise<unknown> => {
    if (!COMMANDS.has(cmd)) throw `unknown command: ${String(cmd)}`;
    const r = (await ipcRenderer.invoke('weft:invoke', cmd, args ?? {})) as { ok: boolean; value?: unknown; error?: string };
    if (!r.ok) throw r.error ?? 'failed';
    return r.value;
  },
});
