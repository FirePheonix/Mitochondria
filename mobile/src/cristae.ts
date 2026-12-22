// The backdrop behind pages: the folded inner membranes of a mitochondrion
// (its cristae), as stacked ribbons ordered-dithered into square pixels, the
// same drawing as the desktop's (desktop/ui/src/components/Cristae.tsx).
// The phone draws it once per size as two paths (strong and soft squares)
// instead of animating a canvas, so it costs nothing while you scroll.

const BAYER = [
  0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22,
  3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21,
].map((v) => (v + 0.5) / 64);

function hash(x: number, y: number) {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function noise(x: number, y: number) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

const fbm = (x: number, y: number) => noise(x, y) * 0.55 + noise(x * 2.1, y * 2.1) * 0.3 + noise(x * 4.3, y * 4.3) * 0.15;

const RIBBONS = [
  { base: 0.62, amp: 0.045, freq: 0.8, phase: 0.4 },
  { base: 0.7, amp: 0.05, freq: 1.2, phase: 2.2 },
  { base: 0.78, amp: 0.045, freq: 1.7, phase: 4.1 },
  { base: 0.86, amp: 0.04, freq: 2.3, phase: 1.3 },
  { base: 0.94, amp: 0.03, freq: 2.9, phase: 5.0 },
];

/** Squares (in grid cells) for a w×h grid: `strong` on the membranes, `soft`
 *  in the haze and the bands beneath them. Each is an SVG path. */
export function cristae(w: number, h: number, seed = 0): { strong: string; soft: string; cells: number } {
  w = Math.max(1, Math.floor(w));
  h = Math.max(1, Math.floor(h));
  const t = seed;
  const lines = RIBBONS.map((rb, k) => {
    const ys = new Float32Array(w);
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const swell = 0.6 + 0.4 * Math.sin(u * 4.4 + k * 1.7);
      ys[x] = rb.base + rb.amp * 0.7 * swell * Math.sin(u * Math.PI * 2 * rb.freq + rb.phase + t) + 0.04 * (fbm(u * 3 + k * 7.1, t * 0.05) - 0.5);
    }
    return ys;
  });
  const edge = 0.7 / h;
  let strong = "";
  let soft = "";
  let cells = 0;
  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const side = 0.35 + 0.65 * Math.min(1, Math.abs(u - 0.5) * 2.6);
      let f = Math.max(0, fbm(x * 0.022 + t, y * 0.034) - 0.58) * 0.8 * 0.6 * (1 - v * 0.75) * side;
      f += Math.exp(-((u - 0.78) ** 2) / 0.05 - ((v - 0.12) ** 2) / 0.03) * 0.09;
      let onLine = false;
      for (let k = 0; k < lines.length; k++) {
        const ys = lines[k];
        const next = x + 1 < w ? ys[x + 1] : ys[x];
        if (v >= Math.min(ys[x], next) - edge && v <= Math.max(ys[x], next) + edge) { onLine = true; break; }
        const d = v - ys[x];
        if (d > 0) f = Math.max(f, (0.09 + k * 0.025) * Math.exp(-d * 18));
      }
      const sq = `M${x} ${y}h1v1h-1z`;
      if (onLine) { strong += sq; cells++; }
      else if (v < RIBBONS[0].base - 0.08 && hash(x, y) > 0.9975 && side > 0.6) { strong += sq; cells++; }
      else if (f > BAYER[(y & 7) * 8 + (x & 7)]) {
        if (f > 0.6) strong += sq;
        else soft += sq;
        cells++;
      }
    }
  }
  return { strong, soft, cells };
}
