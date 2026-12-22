// Signing an agent in on another device, from this phone. Same as desktop/ui/src/lib/signin.ts.

type DeviceLike = { online: boolean; resources: { signed_out?: string[] } };

/** The device is online and says this agent isn't signed in there. A device
 *  that says nothing (an older worker, or one that can't tell) isn't asked. */
export function needsSignIn(d: DeviceLike, agent: string): boolean {
  return d.online && (d.resources.signed_out ?? []).includes(agent);
}

const SIGN_IN = /https:\/\/(?:claude\.ai|console\.anthropic\.com|platform\.claude\.com)\/oauth\//g;
const URL_CHAR = /[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]/;
// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*(?:\x07|\x1b\\)/g;

/** The latest sign-in link in a terminal's output, put back together if the
 *  terminal wrapped it or coloured it; null until one shows up. */
export function signInLink(output: string): string | null {
  const text = output.replace(ANSI, "");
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
