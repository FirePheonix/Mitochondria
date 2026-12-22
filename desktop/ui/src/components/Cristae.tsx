import { useEffect, useRef } from "react";

/**
 * The stage's backdrop: the folded inner membranes of a mitochondrion (its
 * cristae), drawn as stacked ribbons and ordered-dithered into square
 * pixels, with a few cells blinking above them. The busier the network's
 * memory (`pressure`, 0..1), the deeper the folds and the thicker the haze.
 * Drifts slowly; holds still under reduced motion and in hidden tabs.
 */

// 8x8 Bayer matrix, as thresholds in 0..1.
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

// Five membranes, back to front: where they sit, how far they fold, how often, how fast.
const RIBBONS = [
  { base: 0.62, amp: 0.045, freq: 0.8, speed: 0.05, phase: 0.4 },
  { base: 0.7, amp: 0.05, freq: 1.2, speed: -0.07, phase: 2.2 },
  { base: 0.78, amp: 0.045, freq: 1.7, speed: 0.06, phase: 4.1 },
  { base: 0.86, amp: 0.04, freq: 2.3, speed: -0.05, phase: 1.3 },
  { base: 0.94, amp: 0.03, freq: 2.9, speed: 0.07, phase: 5.0 },
];

export function Cristae({ pressure, strength }: { pressure: number; strength: "full" | "faint" }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const load = useRef(pressure);
  load.current = Number.isFinite(pressure) ? Math.min(1, Math.max(0, pressure)) : 0;

  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext("2d")!;
    const cell = 3;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const mouse = { x: -1, y: -1 };
    let w = 0, h = 0, img: ImageData | null = null, raf = 0, last = 0;

    const resize = () => {
      const r = canvas.getBoundingClientRect();
      w = Math.max(1, Math.ceil(r.width / cell));
      h = Math.max(1, Math.ceil(r.height / cell));
      canvas.width = w;
      canvas.height = h;
      img = ctx.createImageData(w, h);
    };

    const draw = (t: number) => {
      if (!img) return;
      const dark = document.documentElement.classList.contains("dark");
      const ink = dark ? 236 : 24;
      // Kept light: the backdrop sets a mood, the page's content is what's read.
      const soft = dark ? 20 : 18, strong = dark ? 54 : 44;
      const p = load.current;
      const fold = 0.7 + 0.7 * p;
      const data = img.data;
      const lines = RIBBONS.map((rb, k) => {
        const ys = new Float32Array(w);
        for (let x = 0; x < w; x++) {
          const u = x / w;
          const swell = 0.6 + 0.4 * Math.sin(u * 4.4 + k * 1.7 + t * 0.03);
          ys[x] = rb.base + rb.amp * fold * swell * Math.sin(u * Math.PI * 2 * rb.freq + rb.phase + t * rb.speed) + 0.04 * (fbm(u * 3 + k * 7.1, t * 0.05) - 0.5);
        }
        return ys;
      });
      const haze = 0.6 + 0.8 * p;
      const mx = mouse.x / cell, my = mouse.y / cell, mr = 2 / (60 * 60);
      const edge = 0.7 / h;
      for (let y = 0; y < h; y++) {
        const v = y / h;
        for (let x = 0; x < w; x++) {
          const u = x / w;
          // Haze above the membranes, thickest near the top right.
          // Calmer down the middle, where the page's text sits.
          const side = 0.35 + 0.65 * Math.min(1, Math.abs(u - 0.5) * 2.6);
          let f = Math.max(0, fbm(x * 0.022 + t * 0.03, y * 0.034 - t * 0.01) - 0.58) * 0.8 * haze * (1 - v * 0.75) * side;
          f += Math.exp(-((u - 0.78) ** 2) / 0.05 - ((v - 0.12) ** 2) / 0.03) * 0.09;
          if (mouse.x >= 0) {
            const ex = x - mx, ey = y - my;
            f += Math.exp(-(ex * ex + ey * ey) * mr) * 0.16;
          }
          let a = 0;
          let onLine = false;
          for (let k = 0; k < lines.length; k++) {
            const ys = lines[k];
            const d = v - ys[x];
            // A steep fold still draws as one line: cover the span to the next column.
            const next = x + 1 < w ? ys[x + 1] : ys[x];
            if (v >= Math.min(ys[x], next) - edge && v <= Math.max(ys[x], next) + edge) { onLine = true; break; }
            // Each membrane casts a soft band beneath it; nearer ones are denser.
            if (d > 0) f = Math.max(f, (0.09 + k * 0.025) * Math.exp(-d * 18));
          }
          if (onLine) a = strong;
          else if (v < RIBBONS[0].base - 0.08 && hash(x, y) > 0.9975 && side > 0.6) a = Math.sin(t * 2 + hash(y, x) * 40) > 0 ? strong : soft;
          else if (f > BAYER[(y & 7) * 8 + (x & 7)]) a = f > 0.6 ? strong * 0.8 : soft;
          const i = (y * w + x) * 4;
          data[i] = data[i + 1] = data[i + 2] = ink;
          data[i + 3] = a;
        }
      }
      ctx.putImageData(img, 0, 0);
    };

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (now - last < 90 || document.hidden) return;
      last = now;
      draw(now / 1000);
    };
    const onMove = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      mouse.x = e.clientX - r.left;
      mouse.y = e.clientY - r.top;
    };

    resize();
    draw(0);
    const ro = new ResizeObserver(() => { resize(); draw(last / 1000); });
    ro.observe(canvas);
    const mo = new MutationObserver(() => draw(last / 1000));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    if (!reduced) {
      raf = requestAnimationFrame(loop);
      window.addEventListener("pointermove", onMove);
    }
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      mo.disconnect();
      window.removeEventListener("pointermove", onMove);
    };
  }, []);

  return <canvas ref={ref} aria-hidden className={`cristae ${strength}`} />;
}
