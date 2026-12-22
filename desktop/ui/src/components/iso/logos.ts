import claudecode from "@lobehub/icons-static-svg/icons/claudecode-color.svg?raw";
import codex from "@lobehub/icons-static-svg/icons/codex-color.svg?raw";
import gemini from "@lobehub/icons-static-svg/icons/gemini-color.svg?raw";
import opencode from "@lobehub/icons-static-svg/icons/opencode.svg?raw";

// The agents' marks for the isometric scenes, as data URLs (the website loads
// them from /agents/; the app carries them, and its CSP allows data: images).
// OpenCode's mark draws in currentColor, which an <image> can't inherit: grey here.
const url = (svg: string) => `data:image/svg+xml;utf8,${encodeURIComponent(svg.replace(/currentColor/g, "#8a8a92"))}`;

export const LOGO = { claudecode: url(claudecode), codex: url(codex), gemini: url(gemini), opencode: url(opencode) };
