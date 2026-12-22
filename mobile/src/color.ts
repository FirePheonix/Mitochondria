// Colour mixing for drawings. The desktop's scenes mix colours in CSS
// (color-mix with the page's variables); React Native has no CSS, so the
// phone mixes them here, from its theme.

type RGBA = [number, number, number, number];

/** #rgb, #rrggbb, #rrggbbaa or rgb()/rgba() to channels (alpha 0..1); null if it isn't one of those. */
export function parse(c: string): RGBA | null {
  const s = c.trim();
  let m = /^#([0-9a-f]{3})$/i.exec(s);
  if (m) {
    const [r, g, b] = [...m[1]].map((h) => parseInt(h + h, 16));
    return [r, g, b, 1];
  }
  m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(s);
  if (m) {
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, m[2] ? parseInt(m[2], 16) / 255 : 1];
  }
  m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+))?\s*\)$/i.exec(s);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] == null ? 1 : Number(m[4])];
  return null;
}

const out = ([r, g, b, a]: RGBA) => {
  const [R, G, B] = [r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))));
  return a >= 1 ? `#${((1 << 24) | (R << 16) | (G << 8) | B).toString(16).slice(1)}` : `rgba(${R},${G},${B},${+a.toFixed(3)})`;
};

/** `pct` percent of `a` over `b` (like CSS color-mix in srgb). `b` may be "transparent". */
export function mix(a: string, pct: number, b: string): string {
  const p = Math.min(100, Math.max(0, pct)) / 100;
  const A = parse(a);
  if (!A) return a;
  if (b === "transparent") return out([A[0], A[1], A[2], A[3] * p]);
  const B = parse(b);
  if (!B) return a;
  // Premultiplied, as CSS does, so a translucent side doesn't drag the hue.
  const alpha = A[3] * p + B[3] * (1 - p);
  if (alpha === 0) return "rgba(0,0,0,0)";
  const ch = (i: number) => (A[i] * A[3] * p + B[i] * B[3] * (1 - p)) / alpha;
  return out([ch(0), ch(1), ch(2), alpha]);
}
