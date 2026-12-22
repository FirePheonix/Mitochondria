/** Open only pages of Mitochondria's own repository (downloads, docs). Port of the Tauri `allowed_url`. */
export const REPO = 'https://github.com/FirePheonix/agent-distib-compute';

export function allowedUrl(url: string): boolean {
  const ok = url === REPO || (url.startsWith(REPO) && url[REPO.length] === '/');
  if (!ok) return false;
  // eslint-disable-next-line no-control-regex
  if (/[\s\u0000-\u001f\u007f-\u009f"&^\\<>|`]/.test(url)) return false;
  const rest = url.slice(REPO.length).toLowerCase();
  return !(rest.includes('..') || rest.includes('%2e') || rest.includes('%2f') || rest.includes('%5c') || rest.includes('//'));
}

/** Hosts where an agent's own sign-in page lives (Claude Code's OAuth). */
const SIGN_IN_HOSTS = ['claude.ai', 'console.anthropic.com', 'platform.claude.com'];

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
  return u.protocol === 'https:' && SIGN_IN_HOSTS.includes(u.hostname) && u.port === '' && u.username === '' && u.password === ''
    && u.pathname.startsWith('/oauth/');
}
