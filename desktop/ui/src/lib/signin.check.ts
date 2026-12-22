// Run with: npm run check
import assert from "node:assert/strict";
import { needsSignIn, signInLink } from "./signin.ts";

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

console.log("signin: ok");
