// Run with: node --experimental-strip-types src/allow.check.ts
import assert from "node:assert/strict";
import { allowedPermission, allowedSignInUrl, allowedUrl, REPO } from "./allow.ts";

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
// The other agents' sign-in pages: Codex (OpenAI, and its device page), Gemini CLI (Google), GitHub's device page.
assert.ok(allowedSignInUrl("https://auth.openai.com/codex/device"));
assert.ok(allowedSignInUrl("https://auth.openai.com/oauth/authorize?client_id=app_x&state=y"));
assert.ok(allowedSignInUrl("https://accounts.google.com/o/oauth2/v2/auth?client_id=681&scope=openid"));
assert.ok(allowedSignInUrl("https://github.com/login/device"));
assert.ok(!allowedSignInUrl("https://accounts.google.com/signin/v2"), "Google: the OAuth path only");
assert.ok(!allowedSignInUrl("https://github.com/FirePheonix"), "GitHub: the device page only");
assert.ok(!allowedSignInUrl("https://auth.openai.com/log-out"), "OpenAI: sign-in paths only");

// The app's own pages may copy and paste; nothing else is granted, and no other page gets it.
const ENTRY = "app://mito/";
assert.ok(allowedPermission("clipboard-sanitized-write", "app://mito/index.html#/jobs", ENTRY));
assert.ok(allowedPermission("clipboard-read", "app://mito/", ENTRY));
assert.ok(!allowedPermission("clipboard-read", "https://claude.ai/", ENTRY), "not another page");
assert.ok(!allowedPermission("media", "app://mito/", ENTRY), "not other permissions");
assert.ok(!allowedPermission("notifications", "app://mito/", ENTRY));

console.log("allow: ok");
