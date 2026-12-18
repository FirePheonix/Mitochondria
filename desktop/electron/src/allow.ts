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
