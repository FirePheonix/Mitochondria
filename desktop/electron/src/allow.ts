/** Open only pages of Mitochondria's own repository (downloads, docs). Port of the Tauri `allowed_url`. */
export const REPO = 'https://github.com/FirePheonix/Mitochondria';

export function allowedUrl(url: string): boolean {
  const ok = url === REPO || (url.startsWith(REPO) && url[REPO.length] === '/');
  if (!ok) return false;
  // eslint-disable-next-line no-control-regex
  if (/[\s\u0000-\u001f\u007f-\u009f"&^\\<>|`]/.test(url)) return false;
  const rest = url.slice(REPO.length).toLowerCase();
  return !(rest.includes('..') || rest.includes('%2e') || rest.includes('%2f') || rest.includes('%5c') || rest.includes('//'));
}

/** Where each agent's own sign-in page lives: host, and the paths that are sign-in pages.
 *  Claude Code (Anthropic's OAuth), Codex (OpenAI's OAuth and device page), Gemini CLI
 *  (Google's OAuth), and GitHub's device page (OpenCode's Copilot sign-in). */
const SIGN_IN_PAGES: Record<string, string[]> = {
  'claude.ai': ['/oauth/'],
  'console.anthropic.com': ['/oauth/'],
  'platform.claude.com': ['/oauth/'],
  'auth.openai.com': ['/oauth/', '/codex/device'],
  'accounts.google.com': ['/o/oauth2/'],
  'github.com': ['/login/device'],
};

/** Our own pages may use the clipboard (copy buttons, and copy and paste in the
 *  terminals); every other permission, and every other page, is refused. */
export function allowedPermission(permission: string, url: string, entry: string): boolean {
  return (permission === 'clipboard-read' || permission === 'clipboard-sanitized-write') && url.startsWith(entry);
}

/** A sign-in link an agent printed in a sign-in terminal: https, one of the
 *  agent's own hosts exactly, its OAuth path, and nothing a shell could read. */
export function allowedSignInUrl(url: string): boolean {
  // eslint-disable-next-line no-control-regex
  if (/[\s\u0000-\u001f\u007f-\u009f"^\\<>|`]/.test(url)) return false;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  const paths = Object.hasOwn(SIGN_IN_PAGES, u.hostname) ? SIGN_IN_PAGES[u.hostname] : [];
  return u.protocol === 'https:' && u.port === '' && u.username === '' && u.password === ''
    && paths.some((p) => (p.endsWith('/') ? u.pathname.startsWith(p) : u.pathname === p || u.pathname.startsWith(`${p}/`)));
}
