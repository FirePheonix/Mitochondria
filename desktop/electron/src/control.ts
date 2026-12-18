import * as fs from 'node:fs';
import * as path from 'node:path';
import { dataDir } from './paths';

export interface ControlInfo {
  port: number;
  token: string;
  pid: number;
  version: string;
  protocol: number;
}

export function readControl(): ControlInfo | null {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(dataDir(), 'control.json'), 'utf8')) as Partial<ControlInfo>;
    if (typeof j.port !== 'number' || typeof j.token !== 'string') return null;
    return { port: j.port, token: j.token, pid: j.pid ?? 0, version: j.version ?? '', protocol: j.protocol ?? 0 };
  } catch {
    return null;
  }
}

/** Call the daemon's control API. Throws an Error whose message is the daemon's error text. */
export async function control(method: 'GET' | 'POST', route: string, body?: unknown, timeoutMs = 30_000): Promise<unknown> {
  const info = readControl();
  if (!info) throw new Error('the Mitochondria background service is not running');
  let res: Response;
  try {
    res = await fetch(`http://127.0.0.1:${info.port}${route}`, {
      method,
      headers: {
        Authorization: `Bearer ${info.token}`,
        ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}),
      },
      body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    throw new Error(`could not reach the Mitochondria background service (${e instanceof Error ? e.message : String(e)})`);
  }
  const text = await res.text();
  let json: unknown = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = text;
    }
  }
  if (!res.ok) {
    const msg =
      json && typeof json === 'object' && 'error' in json
        ? String((json as { error: unknown }).error)
        : typeof json === 'string' && json
          ? json
          : `request failed (${res.status})`;
    throw new Error(msg);
  }
  return json;
}
