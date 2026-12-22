// Run with: node --experimental-strip-types src/allow.check.ts
import assert from "node:assert/strict";
import { allowedSignInUrl, allowedUrl, REPO } from "./allow.ts";

assert.ok(allowedUrl(REPO + "/releases"));
assert.ok(!allowedUrl("https://claude.ai/oauth/authorize?x=1"), "the repo rule stays as it was");

assert.ok(allowedSignInUrl("https://claude.ai/oauth/authorize?code=true&client_id=abc&state=xyz"));
assert.ok(allowedSignInUrl("https://console.anthropic.com/oauth/authorize?client_id=abc"));
assert.ok(allowedSignInUrl("https://platform.claude.com/oauth/authorize?client_id=abc"));
assert.ok(!allowedSignInUrl("http://claude.ai/oauth/authorize"), "https only");
assert.ok(!allowedSignInUrl("https://claude.ai.evil.example/oauth/authorize"), "exact host");
assert.ok(!allowedSignInUrl("https://evil.example/?https://claude.ai/oauth"), "exact host");
assert.ok(!allowedSignInUrl("https://user@claude.ai/oauth/authorize"), "no credentials in the link");
assert.ok(!allowedSignInUrl("https://claude.ai:8443/oauth/authorize"), "default port only");
assert.ok(!allowedSignInUrl("https://claude.ai/settings"), "sign-in pages only");
assert.ok(!allowedSignInUrl("https://claude.ai/oauth/authorize?x=1 & calc"), "nothing a shell could read");
assert.ok(!allowedSignInUrl("file:///etc/passwd"));

console.log("allow: ok");
