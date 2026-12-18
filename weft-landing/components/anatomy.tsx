import { Pixel, type PixelName } from "./pixel";

/* How Mitochondria is put together, told with its cast: every device is a
   cell, and each part of a cell is a part of the product. */

const PARTS: { px: PixelName; name: string; is: string; tint: string; text: string }[] = [
  {
    px: "cell",
    name: "Cell",
    is: "a device you add",
    tint: "#7fe0bf",
    text: "Each laptop, desktop or phone you pair becomes a cell, with its own operating system, runtimes and tools already installed.",
  },
  {
    px: "atp",
    name: "ATP",
    is: "its spare compute",
    tint: "#ffcf3a",
    text: "The memory and CPU a cell can give right now. Work goes to the cell with the most ATP left after it lands.",
  },
  {
    px: "membrane",
    name: "Membrane",
    is: "how it talks",
    tint: "#6fa8ff",
    text: "Pair with a 6-digit code, then cells talk directly over your network or Tailscale. Code and logs never pass through our servers.",
  },
  {
    px: "cytoplasm",
    name: "Cytoplasm",
    is: "its own disk",
    tint: "#c9a4ff",
    text: "Each job gets a workspace on the cell's own SSD: a fresh copy of your repo, its files and its outputs, kept until you want the changes.",
  },
  {
    px: "nucleus",
    name: "Nucleus",
    is: "on your main machine",
    tint: "#9b7bff",
    text: "The coordinator and its MCP server. Claude Code, Codex or any MCP client asks it which cells exist and sends work through it.",
  },
  {
    px: "ribosome",
    name: "Ribosome",
    is: "the worker",
    tint: "#ff6fa8",
    text: "A worker on every cell that runs the jobs, agents, builds and test runs, and streams their output back as it's written.",
  },
];

export function Anatomy() {
  return (
    <section id="anatomy" className="rule scroll-mt-16">
      <div className="pad reveal py-16 sm:py-20">
        <div className="label">anatomy</div>
        <h2 className="h-sec mt-5 max-w-3xl">
          Every device becomes a cell.
          <br />
          <span className="dim">Your main machine holds the nucleus.</span>
        </h2>
        <p className="lede mt-5 max-w-xl">Mitochondria borrows its shape from biology. Here is what each part does.</p>
      </div>
      <div className="grid gap-3 px-4 pb-14 sm:grid-cols-2 sm:px-8 lg:grid-cols-3">
        {PARTS.map((p) => (
          <div key={p.name} className="anat-card max-sm:grid max-sm:grid-cols-[76px_1fr] max-sm:gap-x-4">
            <div className="anat-tile max-sm:row-span-2 max-sm:h-[76px]!" style={{ background: `color-mix(in oklab, ${p.tint} 16%, var(--panel))` }}>
              <Pixel name={p.px} height={68} className="max-sm:h-[46px] max-sm:w-auto" />
            </div>
            <div className="mt-5 flex flex-wrap items-baseline gap-x-2 max-sm:mt-0.5">
              <h3 className="text-[18px] font-semibold text-hi max-sm:text-[17px]">{p.name}</h3>
              <span className="font-mono text-[11.5px] tracking-normal text-faint">{p.is}</span>
            </div>
            <p className="mt-2 text-[14.5px] leading-[1.6] text-mut max-sm:mt-1">{p.text}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
