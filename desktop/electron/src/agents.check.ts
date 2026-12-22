// Run with: npm run check
import assert from "node:assert/strict";
import { cliLogin, readInstall } from "./agents.ts";

const net = { url: "http://127.0.0.1:7070", token: "tok-new" };

// Nothing yet: log the mito command in to this network.
let r = cliLogin(null, net);
assert.deepEqual(JSON.parse(r.write!), { url: "http://127.0.0.1:7070", token: "tok-new" });
assert.equal(cliLogin("not json", net).write !== null, true, "a broken file is replaced");
assert.equal(cliLogin(JSON.stringify({ url: "", token: "" }), net).write !== null, true, "an empty login is filled in");

// Same network: keep what's right, refresh the token, keep its fallbacks.
r = cliLogin(JSON.stringify({ url: "http://localhost:7070/", token: "tok-new" }), net);
assert.equal(r.write, null, "already logged in to this network");
r = cliLogin(JSON.stringify({ url: "http://127.0.0.1:7070", token: "tok-old", fallbacks: ["192.168.1.4:7070"] }), net);
assert.deepEqual(JSON.parse(r.write!), { url: "http://127.0.0.1:7070", token: "tok-new", fallbacks: ["192.168.1.4:7070"] });

// Another network: never overwrite it; say so.
r = cliLogin(JSON.stringify({ url: "http://10.0.0.9:7070", token: "theirs" }), net);
assert.equal(r.write, null);
assert.match(r.note!, /10\.0\.0\.9:7070/);

// What `mito mcp install` said, per agent.
const lines = [
  "claude: added (user scope)",
  "codex: not installed, skipped",
  "gemini: already set up (C:\\Users\\me\\.gemini\\settings.json)",
  "opencode: could not update x: bad json",
];
assert.deepEqual(readInstall(lines), [
  { agent: "claude", state: "connected", detail: "added (user scope)" },
  { agent: "codex", state: "missing", detail: "not installed, skipped" },
  { agent: "gemini", state: "connected", detail: "already set up (C:\\Users\\me\\.gemini\\settings.json)" },
  { agent: "opencode", state: "failed", detail: "could not update x: bad json" },
]);
assert.deepEqual(readInstall(["claude: would run `claude mcp add --scope user mito -- C:\\mito.exe mcp`", "gemini: would update C:\\g.json"]).map((a) => a.state), ["ready", "ready"]);

console.log("agents: ok");
