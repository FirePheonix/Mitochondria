import { net, protocol } from 'electron';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';

/** Same policy as the Tauri config. `connect-src 'none'`: the renderer only talks through the preload bridge.
 *  `media-src https:` lets How it works stream its story videos from their links (videos only; no scripts). */
export const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; media-src 'self' https:; " +
  "connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";

export const SCHEME = 'app';
export const HOST = 'mito';
export const ENTRY = `${SCHEME}://${HOST}/`;

/** Must run before `app.whenReady()`. */
export function registerScheme(): void {
  protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
}

/** Map a request URL onto a file under `root`, or null if it would escape it. */
export function resolveInside(root: string, requestUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(requestUrl);
  } catch {
    return null;
  }
  if (url.protocol !== `${SCHEME}:` || url.hostname !== HOST) return null;
  let rel: string;
  try {
    rel = decodeURIComponent(url.pathname);
  } catch {
    return null;
  }
  if (rel.includes('\0') || rel.includes('\\')) return null;
  if (rel === '/' || rel === '') rel = '/index.html';
  const base = path.resolve(root);
  const full = path.resolve(base, '.' + rel);
  if (full !== base && !full.startsWith(base + path.sep)) return null;
  return full;
}

export function serveUi(root: string): void {
  protocol.handle(SCHEME, async (request) => {
    const file = resolveInside(root, request.url);
    const headers = { 'Content-Security-Policy': CSP, 'X-Content-Type-Options': 'nosniff' };
    if (!file) return new Response('forbidden', { status: 403, headers });
    try {
      const st = await fs.promises.stat(file);
      if (!st.isFile()) return new Response('not found', { status: 404, headers });
    } catch {
      return new Response('not found', { status: 404, headers });
    }
    const res = await net.fetch(pathToFileURL(file).toString());
    const out = new Headers(res.headers);
    for (const [k, v] of Object.entries(headers)) out.set(k, v);
    return new Response(res.body, { status: res.status, headers: out });
  });
}
