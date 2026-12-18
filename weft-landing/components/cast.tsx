import { Pixel, type PixelName } from "./pixel";

/* The cast, out together: a dark band with the heading on the left, what
   they do on the right, and the whole cell's characters in a loose wave
   along the bottom, each hopping on its own beat. */

const CAST: { px: PixelName; h: number; y: number; r: number; d: number; name: string }[] = [
  { px: "nucleus", h: 104, y: 10, r: -4, d: 0, name: "nucleus" },
  { px: "ribosome", h: 92, y: 64, r: 5, d: 0.35, name: "ribosome" },
  { px: "mito", h: 84, y: 22, r: -3, d: 0.7, name: "mitochondrion" },
  { px: "atp", h: 96, y: 78, r: 6, d: 0.15, name: "ATP" },
  { px: "cell", h: 108, y: 6, r: -2, d: 0.55, name: "cell" },
  { px: "membrane", h: 98, y: 84, r: 4, d: 0.9, name: "membrane" },
  { px: "cytoplasm", h: 100, y: 40, r: -5, d: 0.25, name: "cytoplasm" },
  { px: "ribosome", h: 80, y: 92, r: -6, d: 0.8, name: "ribosome" },
  { px: "atp", h: 76, y: 30, r: 3, d: 0.45, name: "ATP" },
];

export function CastBand() {
  return (
    <section className="cast-band rule">
      <div className="grid gap-8 px-6 pt-14 sm:px-12 sm:pt-20 lg:grid-cols-[1.2fr_1fr]">
        <h2 className="cast-title reveal">
          A whole cell,
          <br />
          working for you.
        </h2>
        <div className="reveal space-y-4 text-[17px] leading-[1.65] lg:pt-2">
          <p>
            <span className="text-white">The nucleus on your laptop hands out the work.</span> Ribosomes on every other device pick it up: agents,
            builds, test runs, whatever needs the room.
          </p>
          <p>They run where there&apos;s the most ATP to spare, keep going when a device drops, and bring the results home when they&apos;re done.</p>
        </div>
      </div>

      <div className="cast-row" aria-label="Mitochondria's cast: nucleus, ribosomes, the mitochondrion, ATP, a cell, the membrane and cytoplasm" role="img">
        {CAST.map((c, i) => (
          <span key={i} className="cast-one" style={{ marginTop: c.y, rotate: `${c.r}deg`, animationDelay: `${c.d}s` }}>
            <Pixel name={c.px} height={c.h} />
          </span>
        ))}
      </div>
    </section>
  );
}
