import { SPRITES } from "../lib/sprites";

/* The site's pixel characters (Mitochondria's cast: the mitochondrion
   itself, a cell, ATP, the membrane, cytoplasm, the nucleus and a
   ribosome), drawn as crisp squares. Eyes blink and the whole character
   bobs gently, unless the visitor prefers less motion. */

export type PixelName = keyof typeof SPRITES;

export function Pixel({ name, height = 48, className = "", still = false, label }: { name: PixelName; height?: number | string; className?: string; still?: boolean; label?: string }) {
  const s = SPRITES[name];
  const pal = s.pal as Record<string, string>;
  const body: React.ReactNode[] = [];
  const eyes: React.ReactNode[] = [];
  s.rows.forEach((row, y) => {
    // one rectangle per run of the same colour
    let x = 0;
    while (x < row.length) {
      const ch = row[x];
      let n = 1;
      while (x + n < row.length && row[x + n] === ch) n++;
      const fill = pal[ch];
      if (ch !== "." && fill) {
        const r = <rect key={`${x}-${y}`} x={x} y={y} width={n} height={1} fill={fill} />;
        (ch === "e" || ch === "w" ? eyes : body).push(r);
      }
      x += n;
    }
  });
  return (
    <svg
      viewBox={`0 0 ${s.w} ${s.h}`}
      height={typeof height === "number" ? height : undefined}
      width={typeof height === "number" ? (height * s.w) / s.h : undefined}
      style={typeof height === "string" ? { height, width: "auto" } : undefined}
      shapeRendering="crispEdges"
      className={`${still ? "" : "px-bob"} inline-block shrink-0 ${className}`}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {body}
      <g className={still ? "" : "px-blink"}>{eyes}</g>
    </svg>
  );
}
