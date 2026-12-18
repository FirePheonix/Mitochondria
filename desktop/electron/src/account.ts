import { app, BrowserWindow, safeStorage, shell } from 'electron';
import { createHash, randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { join } from 'node:path';

/**
 * Sign in to a Mitochondria account through the system browser, the way Claude Code
 * and Cursor do it (docs/accounts-and-sign-in.md):
 *
 *   1. listen on 127.0.0.1:<random port>, one request only;
 *   2. open <server>/auth/desktop with a PKCE challenge and a random state;
 *   3. the user signs in with Google there and presses Allow;
 *   4. the page sends the browser to our listener with a one-time code;
 *   5. we trade code + verifier for an app token and keep it encrypted with
 *      the OS keychain (safeStorage). The token never appears in a URL.
 */

/** Where the account site lives. Set MITO_ACCOUNT_URL, or change this once the site has its domain. */
export const ACCOUNT_URL = (process.env.MITO_ACCOUNT_URL || 'http://localhost:3000').replace(/\/+$/, '');

export type AccountUser = { sub: string; email: string; name: string; picture?: string };
type Stored = { token: string; user: AccountUser; expires_at: number; server: string };

const file = () => join(app.getPath('userData'), 'account.bin');
const b64url = (b: Buffer) => b.toString('base64url');
let memory: Stored | null = null; // used only when the OS offers no keychain
let pending: Promise<AccountUser> | null = null;

function save(s: Stored): void {
  if (safeStorage.isEncryptionAvailable()) {
    writeFileSync(file(), safeStorage.encryptString(JSON.stringify(s)), { mode: 0o600 });
  } else {
    memory = s; // never write a token to disk in the clear
  }
}

function load(): Stored | null {
  if (memory) return memory;
  try {
    if (!existsSync(file()) || !safeStorage.isEncryptionAvailable()) return null;
    return JSON.parse(safeStorage.decryptString(readFileSync(file()))) as Stored;
  } catch {
    return null;
  }
}

/** The signed-in account, or null. Expired tokens count as signed out. */
export function accountGet(): { user: AccountUser; expires_at: number; server: string } | null {
  const s = load();
  if (!s || s.expires_at <= Date.now() || s.server !== ACCOUNT_URL) return null;
  return { user: s.user, expires_at: s.expires_at, server: s.server };
}

export function accountSignOut(): null {
  memory = null;
  rmSync(file(), { force: true });
  return null;
}

/** The app token for calls to the account server (not exposed to the page). */
export function accountToken(): string | null {
  const s = load();
  return s && s.expires_at > Date.now() && s.server === ACCOUNT_URL ? s.token : null;
}

const page = (title: string, body: string) =>
  `<!doctype html><meta charset="utf-8"><title>${title}</title><body style="font:15px system-ui;display:grid;place-items:center;height:90vh;margin:0;background:#fafaf8;color:#121211"><div style="text-align:center"><h1 style="font-size:22px;margin:0 0 8px">${title}</h1><p style="color:#6c6e78;margin:0">${body}</p></div>`;

function focusApp(): void {
  const w = BrowserWindow.getAllWindows()[0];
  if (!w) return;
  if (w.isMinimized()) w.restore();
  w.show();
  w.focus();
}

/** Run the whole browser sign-in. Resolves with the user once signed in. */
export function accountSignIn(): Promise<AccountUser> {
  if (pending) return pending;
  pending = new Promise<AccountUser>((resolve, reject) => {
    const verifier = b64url(randomBytes(32));
    const challenge = b64url(createHash('sha256').update(verifier).digest());
    const state = b64url(randomBytes(16));
    let server: Server | null = null;
    const timer = setTimeout(() => finish(new Error('sign-in timed out; try again')), 5 * 60_000);

    function finish(err: Error | null, user?: AccountUser) {
      clearTimeout(timer);
      server?.close();
      server = null;
      if (err) reject(err);
      else resolve(user!);
    }

    server = createServer(async (req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (url.pathname !== '/callback') {
        res.writeHead(404).end();
        return;
      }
      if (url.searchParams.get('state') !== state || !url.searchParams.get('code')) {
        res.writeHead(400, { 'content-type': 'text/html' }).end(page('Sign-in failed', 'This link did not come from the sign-in you started. Try again from Mitochondria.'));
        finish(new Error('sign-in was not completed'));
        return;
      }
      try {
        const r = await fetch(`${ACCOUNT_URL}/api/auth/desktop/token`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ code: url.searchParams.get('code'), verifier }),
        });
        if (!r.ok) throw new Error('the account server refused the sign-in');
        const out = (await r.json()) as { token: string; user: AccountUser; expires_at: number };
        save({ token: out.token, user: out.user, expires_at: out.expires_at, server: ACCOUNT_URL });
        res.writeHead(200, { 'content-type': 'text/html' }).end(page('You are signed in', 'You can close this tab and go back to Mitochondria.'));
        focusApp();
        finish(null, out.user);
      } catch (e) {
        res.writeHead(502, { 'content-type': 'text/html' }).end(page('Sign-in failed', 'Mitochondria could not reach the account server. Try again.'));
        finish(e instanceof Error ? e : new Error(String(e)));
      }
    });
    server.on('error', (e) => finish(e));
    // Loopback only, random free port.
    server.listen(0, '127.0.0.1', () => {
      const addr = server?.address();
      if (!addr || typeof addr === 'string') return finish(new Error('could not open a local port for sign-in'));
      const q = new URLSearchParams({ port: String(addr.port), state, challenge, device: hostname() });
      shell.openExternal(`${ACCOUNT_URL}/auth/desktop?${q}`).catch((e) => finish(e));
    });
  }).finally(() => {
    pending = null;
  });
  return pending;
}
