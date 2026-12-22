// How Mitochondria is put together, told as a cell. The same words as the
// desktop app (desktop/ui/src/lib/anatomy.ts) and the website, so the phone,
// the computer and the site always say the same thing.

export type Px = "mito" | "nucleus" | "membrane" | "cell" | "atp" | "ribosome" | "cytoplasm";
export type Part = { px: Px; name: string; is: string; tint: string; text: string };

export const PARTS: Part[] = [
  {
    px: "nucleus", name: "Nucleus", is: "your main laptop", tint: "#9b7bff",
    text: "The coordinator runs here, with its MCP server. It knows every device, decides where each job goes, and Claude Code or any MCP client sends work through it.",
  },
  {
    px: "membrane", name: "Membrane", is: "your network", tint: "#6fa8ff",
    text: "Who's inside and what crosses. A device joins with a 6-digit pairing code, then devices talk directly over your network or Tailscale. Code and logs never pass through our servers.",
  },
  {
    px: "cell", name: "Cell", is: "each device you add", tint: "#7fe0bf",
    text: "Every laptop, desktop or phone you pair, with its own system, runtimes and tools already installed.",
  },
  {
    px: "atp", name: "ATP", is: "spare compute", tint: "#ffcf3a",
    text: "The memory and CPU a device can give right now. Work goes to the device with the most ATP left after it lands, and never takes what you're using.",
  },
  {
    px: "ribosome", name: "Ribosome", is: "the worker on each device", tint: "#ff6fa8",
    text: "Runs the jobs (agents, builds, test runs) and streams their output back as it's written.",
  },
  {
    px: "cytoplasm", name: "Cytoplasm", is: "a job's workspace", tint: "#c9a4ff",
    text: "Each job gets its own space on that device's disk: a fresh copy of your repo, its files and outputs, kept until you take the changes.",
  },
  {
    px: "mito", name: "Mitochondria", is: "the whole of it", tint: "#ff8a5c",
    text: "The powerhouse: it turns the devices you already own into energy for your agents, so big work doesn't all land on one laptop.",
  },
];

export const part = (px: Px): Part => PARTS.find((p) => p.px === px)!;

/** The stories, drawn in the website's isometric style. `video` is a link to a
 *  recorded version (https); when one is set the phone offers to play it.
 *  Videos are streamed from their link, never bundled into the app. */
export type SceneId = "fleet" | "dropout" | "patch";
export type Scene = { id: SceneId; title: string; text: string; video?: string };

export const SCENES: Scene[] = [
  {
    id: "fleet", title: "The nucleus hands out the work",
    text: "Your agent splits a big task into subagents. Instead of all of them filling one laptop's memory, each one goes to the device with the most ATP, works there, and streams back home.",
    video: undefined,
  },
  {
    id: "dropout", title: "Devices drop, work doesn't",
    text: "Close a lid and walk away. After 30 seconds without a heartbeat the job starts again on another device; when the first comes back, its stale copy is stopped.",
    video: undefined,
  },
  {
    id: "patch", title: "The work comes home",
    text: "A finished job's changes stay in its workspace until you want them. Look at the diff, then apply it to your repo.",
    video: undefined,
  },
];

export const scene = (id: SceneId): Scene => SCENES.find((s) => s.id === id)!;

/** The video for a scene, or null to play the drawing. Only https links count.
 *  (A pattern, not URL: React Native's URL is incomplete.) */
export function sceneVideo(s: { video?: string }): string | null {
  const v = s.video?.trim();
  return v && /^https:\/\/[^\s/]+\.[^\s/]+(\/\S*)?$/i.test(v) ? v : null;
}
