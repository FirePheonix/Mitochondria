// Run with: npm run check
import assert from "node:assert/strict";
import { agentPrompt } from "./agentPrompt.ts";

const laptop = { online: true, info: { name: "Laptop", platform: "windows", agents: [{ kind: "claude" }, { kind: "codex" }] }, resources: { mem_available_mb: 6200 } };
const phone = { online: true, info: { name: "Pixel", platform: "android", agents: [{ kind: "claude" }] }, resources: { mem_available_mb: 1900 } };
const away = { online: false, info: { name: "Old box", platform: "linux", agents: [] }, resources: { mem_available_mb: 0 } };

const p = agentPrompt([laptop, phone, away]);
// It sets the agent up if the tools are missing, and uses the real tool names.
assert.match(p, /mito mcp install/);
for (const tool of ["mito_devices", "mito_spawn_agent", "mito_run", "mito_diff", "mito_send"]) assert.ok(p.includes(tool), tool);
// It names the devices that are online, what they are and what they can run, and skips the away one.
assert.match(p, /Laptop \(Windows computer, 6\.1 GB free; Claude Code, Codex\)/);
assert.match(p, /Pixel \(Android phone, 1\.9 GB free; Claude Code\): small, light tasks only/);
assert.ok(!p.includes("Old box"), "offline devices aren't offered");
// Changes come back for review; nothing is applied behind the user's back.
assert.match(p, /before anything is applied/);
// It ends where the user types the task.
assert.ok(p.endsWith("The task: "), JSON.stringify(p.slice(-30)));
// With no devices known yet, it still reads well and asks the agent to look.
const bare = agentPrompt([]);
assert.ok(!bare.includes("My devices"), "no empty device list");
assert.match(bare, /mito_devices/);

console.log("agentPrompt: ok");
