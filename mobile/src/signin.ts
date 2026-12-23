// Signing an agent in on another device, from this phone.
// The desktop app has the same file: desktop/ui/src/lib/signin.ts.

type DeviceLike = { online: boolean; resources: { signed_out?: string[] } };
type AgentDevice = { info: { platform: string; agents: { kind: string; path: string }[] } };

/** The device is online and says this agent isn't signed in there. A device
 *  that says nothing (an older worker, or one that can't tell) isn't asked. */
export function needsSignIn(d: DeviceLike, agent: string): boolean {
  return d.online && (d.resources.signed_out ?? []).includes(agent);
}

/** The command that starts an agent's sign-in in a terminal where no browser can
 *  open: Claude Code shows a link and asks for the code back, Codex signs in with a
 *  one-time code typed on its page (nothing to paste back), Gemini CLI prints its
 *  link instead of opening one, OpenCode asks which provider. */
export function signInScript(agent: string, dv: AgentDevice | undefined): string {
  const win = dv?.info.platform === "windows";
  const path = dv?.info.agents.find((a) => a.kind === agent)?.path;
  const exe = !path ? agent : win ? `"${path}"` : `'${path.replace(/'/g, "'\\''")}'`;
  switch (agent) {
    case "codex":
      return `${exe} login --device-auth`;
    case "gemini":
      return win ? `set NO_BROWSER=true&& ${exe}` : `NO_BROWSER=true ${exe}`;
    case "opencode":
      return `${exe} auth login`;
    default:
      return exe;
  }
}

/** Agents' own sign-in pages: Claude's OAuth, OpenAI's (and Codex's device page),
 *  Google's OAuth for Gemini CLI, GitHub's device page. */
const SIGN_IN = /https:\/\/(?:(?:claude\.ai|console\.anthropic\.com|platform\.claude\.com)\/oauth\/|auth\.openai\.com\/(?:oauth\/|codex\/device)|accounts\.google\.com\/o\/oauth2\/|github\.com\/login\/device)/g;
const URL_CHAR = /[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]/;
// eslint-disable-next-line no-control-regex
const OSC = /\x1b\]([^\x07\x1b]*)(?:\x07|\x1b\\)/g;
// eslint-disable-next-line no-control-regex
const CSI = /\x1b\[[0-9;?]*[ -/]*[@-~]/g;

const isSignInUrl = (u: string) => new RegExp(`^(?:${SIGN_IN.source})`).test(u) && [...u].every((c) => URL_CHAR.test(c));

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
/** Base64 to text, for the ASCII links agents put on the clipboard; null if it isn't base64. */
function unbase64(s: string): string | null {
  let bits = 0;
  let acc = 0;
  let out = "";
  for (const c of s.replace(/=+$/, "")) {
    const v = B64.indexOf(c);
    if (v < 0) return null;
    acc = ((acc << 6) | v) & 0xffffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out += String.fromCharCode((acc >> bits) & 0xff);
    }
  }
  return out;
}

/** The link an agent handed the terminal itself: copied to the clipboard (OSC 52,
 *  as Claude Code does) or behind a hyperlink (OSC 8). These are whole, while the
 *  text drawn on screen may be shortened or wrapped. */
function linkFromEscapes(output: string): string | null {
  let found: string | null = null;
  for (const m of output.matchAll(OSC)) {
    const body = m[1];
    let candidate: string | null = null;
    if (body.startsWith("52;")) candidate = unbase64(body.slice(body.indexOf(";", 3) + 1));
    else if (body.startsWith("8;")) candidate = body.slice(body.indexOf(";", 2) + 1);
    if (candidate && isSignInUrl(candidate.trim())) found = candidate.trim();
  }
  return found;
}

/** The terminal's output as plain text. */
const plain = (output: string) => output.replace(OSC, "").replace(CSI, "");

/** The latest sign-in link in a terminal's output: the one the agent copied or linked
 *  if there is one, else the drawn one put back together if the terminal wrapped it or
 *  coloured it; null until one shows up. */
export function signInLink(output: string): string | null {
  const handed = linkFromEscapes(output);
  if (handed) return handed;
  const text = plain(output);
  let start = -1;
  for (const m of text.matchAll(SIGN_IN)) start = m.index ?? start;
  if (start < 0) return null;
  let url = "";
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (c === "\r" || c === "\n") {
      // A wrapped line carries on with more of the link; a blank line or text after a space ends it.
      const next = text.slice(i).match(/^[\r\n]+/)?.[0].length ?? 1;
      const line = text.slice(i + next).split(/[\r\n]/, 1)[0].trimEnd();
      if (next > 2 || !line || ![...line].every((ch) => URL_CHAR.test(ch))) break;
      i += next - 1;
      continue;
    }
    if (!URL_CHAR.test(c)) break;
    url += c;
  }
  return url;
}

/** The one-time code a device sign-in asks you to type on its page (Codex, GitHub):
 *  like ABCD-12EF, after the word "code". Null when the flow has none. */
export function deviceCode(output: string): string | null {
  let code: string | null = null;
  for (const m of plain(output).matchAll(/code[^\r\n]{0,30}?(?<![A-Za-z0-9])([A-Z0-9]{4}-[A-Z0-9]{4,5})(?![A-Za-z0-9-])/g)) code = m[1];
  return code;
}
