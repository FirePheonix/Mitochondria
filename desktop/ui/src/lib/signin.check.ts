// Run with: npm run check
import assert from "node:assert/strict";
import { deviceCode, needsSignIn, signInLink, signInScript } from "./signin.ts";

const dev = (signed_out?: string[], online = true) => ({ online, resources: { signed_out } });
assert.equal(needsSignIn(dev(["claude"]), "claude"), true);
assert.equal(needsSignIn(dev([]), "claude"), false);
assert.equal(needsSignIn(dev(undefined), "claude"), false, "an older worker says nothing: don't ask");
assert.equal(needsSignIn(dev(["claude"], false), "claude"), false, "offline: nothing to sign in to");

const url = "https://claude.ai/oauth/authorize?code=true&client_id=9d1c&response_type=code&state=abc123";
assert.equal(signInLink(`Open this link:\r\n${url}\r\n\r\nPaste code here > `), url);
// Coloured, and wrapped by the terminal mid-link.
assert.equal(signInLink(`\x1b[1mBrowser didn't open?\x1b[0m Use this url:\r\n\x1b[4m${url.slice(0, 40)}\r\n${url.slice(40)}\x1b[24m\r\n`), url);
assert.equal(signInLink("https://example.com/oauth/authorize?x=1"), null, "other hosts are not sign-in links");
assert.equal(signInLink("no link yet"), null);
assert.equal(signInLink(`${url}\r\nPaste code here if prompted > `), url, "the prompt on the next line isn't part of it");
// The most recent link wins (a retry prints a new one).
assert.equal(signInLink(`${url}\r\nexpired, try again\r\n${url}2\r\n`), url + "2");

// Claude Code puts the whole link on the clipboard (OSC 52) and may draw a shortened
// copy on screen: the clipboard's copy wins, so the page gets its client_id.
const b64 = (s: string) => Buffer.from(s).toString("base64");
const shown = "https://claude.ai/oauth/authorize?z-o-Wowi5-iu0JHf6hTpneXRHlnK8uZYa7s\r\nUBxTIK-EMk\r\n";
assert.equal(signInLink(`\x1b]52;c;${b64(url)}\x07${shown}`), url);
assert.equal(signInLink(`${shown}\x1b]52;c;${b64(url)}\x1b\\`), url, "ST-terminated, after the drawn copy");
// A terminal hyperlink (OSC 8): its target is the link, whatever text it shows.
assert.equal(signInLink(`\x1b]8;;${url}\x1b\\https://claude.ai/oauth/authorize?z-o…\x1b]8;;\x1b\\\r\n`), url);
// A title set with ST doesn't swallow the text after it.
assert.equal(signInLink(`\x1b]0;claude\x1b\\Open this link:\r\n${url}\r\n`), url);
// The clipboard copy is used only when it is a sign-in link.
assert.equal(signInLink(`\x1b]52;c;${b64("npm test")}\x07${url}\r\n`), url);
// The other agents' sign-in pages.
assert.equal(signInLink("Open https://auth.openai.com/codex/device in your browser\r\n"), "https://auth.openai.com/codex/device");
const google = "https://accounts.google.com/o/oauth2/v2/auth?redirect_uri=https%3A%2F%2Fcodeassist.google.com%2Fauthcode&client_id=681&scope=openid";
assert.equal(signInLink(`Please visit the following URL to authorize the application:\r\n\r\n${google}\r\n\r\nEnter the authorization code: `), google);
assert.equal(signInLink("Go to https://github.com/login/device and enter the code\r\n"), "https://github.com/login/device");
assert.equal(signInLink("https://accounts.google.com/signin/v2"), null, "only the OAuth paths");

// Codex's device sign-in shows a one-time code to type on its page.
assert.equal(deviceCode("2. Enter this one-time code \x1b[94mABCD-12EF\x1b[0m\r\n   (expires in 15 minutes)"), "ABCD-12EF");
assert.equal(deviceCode("enter the code: WDJB-MJHT"), "WDJB-MJHT");
assert.equal(deviceCode(`${url}\r\nPaste code here if prompted > `), null, "Claude's flow has no device code");

// The command that starts each agent's sign-in, where no browser can open.
const unix = { info: { platform: "android", agents: ["claude", "codex", "gemini", "opencode"].map((k) => ({ kind: k, path: `/usr/local/bin/${k}` })) } };
const win = { info: { platform: "windows", agents: [{ kind: "codex", path: "C:\\npm\\codex.exe" }, { kind: "gemini", path: "C:\\npm\\gemini.cmd" }] } };
assert.equal(signInScript("claude", unix), "'/usr/local/bin/claude'");
assert.equal(signInScript("codex", unix), "'/usr/local/bin/codex' login --device-auth");
assert.equal(signInScript("gemini", unix), "NO_BROWSER=true '/usr/local/bin/gemini'");
assert.equal(signInScript("opencode", unix), "'/usr/local/bin/opencode' auth login");
assert.equal(signInScript("codex", win), '"C:\\npm\\codex.exe" login --device-auth');
assert.equal(signInScript("gemini", win), 'set NO_BROWSER=true&& "C:\\npm\\gemini.cmd"');
assert.equal(signInScript("claude", undefined), "claude", "an agent the device didn't report runs by name");

console.log("signin: ok");
