import { app, dialog } from 'electron';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { readControl } from './control';
import { dataDir } from './paths';

export const PROTOCOL = 1;
const exe = process.platform === 'win32' ? '.exe' : '';

export type Attach = { ok: true; version: string } | { ok: false; reason: 'down' | 'mismatch'; protocol?: number };

/** Locate the mito command (the CLI, which serves `mito mcp` to agents) the same way as mitod. */
export function findMito(): string | null {
  const cands: string[] = [];
  if (process.env.MITO_CLI_BIN) cands.push(process.env.MITO_CLI_BIN);
  if (app.isPackaged) cands.push(path.join(process.resourcesPath, `mito${exe}`));
  else {
    const root = path.resolve(app.getAppPath(), '..', '..', 'target');
    cands.push(path.join(root, 'release', `mito${exe}`), path.join(root, 'debug', `mito${exe}`));
  }
  return cands.find((p) => fs.existsSync(p)) ?? null;
}

/** Locate the mitod binary: env override, packaged resources, then the cargo target dir. */
export function findDaemon(): string | null {
  const cands: string[] = [];
  if (process.env.MITO_DAEMON_BIN) cands.push(process.env.MITO_DAEMON_BIN);
  if (app.isPackaged) cands.push(path.join(process.resourcesPath, `mitod${exe}`));
  else {
    const root = path.resolve(app.getAppPath(), '..', '..', 'target');
    cands.push(path.join(root, 'release', `mitod${exe}`), path.join(root, 'debug', `mitod${exe}`));
  }
  return cands.find((p) => fs.existsSync(p)) ?? null;
}

/** Ask a running daemon for its version (null when nothing answers). */
export async function probe(): Promise<{ version: string; protocol: number } | null> {
  const info = readControl();
  if (!info) return null;
  try {
    const res = await fetch(`http://127.0.0.1:${info.port}/control/version`, {
      headers: { Authorization: `Bearer ${info.token}` },
      signal: AbortSignal.timeout(1500),
    });
    if (!res.ok) return null;
    const j = (await res.json()) as { version?: string; protocol?: number };
    return { version: String(j.version ?? ''), protocol: Number(j.protocol ?? 0) };
  } catch {
    return null;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitFor(pred: () => Promise<boolean>, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await pred()) return true;
    await sleep(200);
  }
  return false;
}

function spawnDaemon(): void {
  const bin = findDaemon();
  if (!bin) throw new Error('the Mitochondria background service (mitod) was not found next to the app');
  const script = /\.(mjs|js)$/.test(bin); // lets tests point MITO_DAEMON_BIN at the mock
  const child = spawn(script ? process.execPath : bin, script ? [bin, 'run'] : ['run'], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    env: { ...process.env, MITO_DATA_DIR: dataDir(), ...(script ? { ELECTRON_RUN_AS_NODE: '1' } : {}) },
  });
  child.on('error', () => {});
  child.unref(); // the daemon outlives the window and the app
}

/** Attach to a running daemon, or start one and wait up to 10 s for it. */
export async function attachOrSpawn(): Promise<Attach> {
  let p = await probe();
  if (!p) {
    spawnDaemon();
    if (!(await waitFor(async () => (p = await probe()) !== null, 10_000))) return { ok: false, reason: 'down' };
  }
  if (p && p.protocol !== PROTOCOL) return { ok: false, reason: 'mismatch', protocol: p.protocol };
  return { ok: true, version: p?.version ?? '' };
}

/** Stop the running daemon (by the pid in control.json) and start a fresh one. */
export async function restartDaemon(): Promise<Attach> {
  const info = readControl();
  if (info?.pid) {
    try {
      process.kill(info.pid);
    } catch {
      /* already gone */
    }
  }
  await waitFor(async () => (await probe()) === null, 5_000);
  return attachOrSpawn();
}

/** Attach, and tell the person when that fails. Returns true when the UI can be shown. */
export async function ensureDaemon(): Promise<boolean> {
  let r: Attach;
  try {
    r = await attachOrSpawn();
  } catch (e) {
    dialog.showErrorBox('Mitochondria', e instanceof Error ? e.message : String(e));
    return false;
  }
  if (r.ok) return true;
  if (r.reason === 'mismatch') {
    const { response } = await dialog.showMessageBox({
      type: 'warning',
      title: 'Mitochondria',
      message: 'An older Mitochondria background service is running.',
      detail: `It speaks protocol ${r.protocol}, this app needs protocol ${PROTOCOL}. Restarting it stops any work it is sharing right now.`,
      buttons: ['Restart service', 'Quit'],
      defaultId: 0,
      cancelId: 1,
    });
    if (response !== 0) return false;
    try {
      r = await restartDaemon();
    } catch (e) {
      dialog.showErrorBox('Mitochondria', e instanceof Error ? e.message : String(e));
      return false;
    }
    if (r.ok) return true;
  }
  dialog.showErrorBox('Mitochondria', 'The Mitochondria background service did not start. Try again, or run "mitod run" from a terminal to see why.');
  return false;
}
