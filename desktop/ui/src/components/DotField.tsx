import { useEffect, useRef } from "react";

/**
 * A halftone field behind the page: an even grid of tiny dots whose
 * brightness follows a few slow, folded bands, the look of light on cloth
 * seen through a dot-matrix screen. The grid is laid out in device pixels,
 * so every dot is the same crisp size at any display scaling. Drawn once
 * per size or theme change; it never animates and never takes pointer
 * events.
 *
 *   hero    the top of a page, strongest toward the top right
 *   corner  the foot of the sidebar, rising from the bottom left
 *   full    a whole screen (onboarding)
 */
export type DotVariant = "hero" | "corner" | "full";

const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function envelope(v: DotVariant, u: number, w: number): number {
  if (v === "hero") return smooth(1.0, 0.1, Math.hypot((1 - u) * 0.8, w * 1.1)) * smooth(0.95, 0.2, w);
  if (v === "corner") return smooth(1, 0.1, Math.hypot(u * 0.9, (1 - w) * 1.2));
  return 0.35 + 0.65 * Math.max(smooth(1.1, 0.1, Math.hypot(1 - u, w)), smooth(1.1, 0.2, Math.hypot(u, 1 - w)));
}

/** Brightness of the cloth at a point, 0..1, in css pixels. */
function cloth(x: number, y: number): number {
  // Two long folds crossing at a shallow angle, each bent by a slow wave.
  const f1 = (x * 0.80 - y * 0.60) / 110 + 1.3 * Math.sin(y / 210 + x / 520);
  const f2 = (x * 0.42 + y * 0.91) / 170 + 0.9 * Math.sin(x / 330 - y / 260);
  const a = 0.5 + 0.5 * Math.sin(f1);
  const b = 0.5 + 0.5 * Math.sin(f2 + 1.1);
  return smooth(0.42, 1.05, a * 0.72 + b * 0.42);
}

function draw(canvas: HTMLCanvasElement, variant: DotVariant, strength: number) {
  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const W = Math.max(1, Math.round(rect.width * dpr)), H = Math.max(1, Math.round(rect.height * dpr));
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const rgb = (getComputedStyle(document.documentElement).getPropertyValue("--dots").trim() || "255 255 245").split(/\s+/).map(Number);
  const dark = document.documentElement.classList.contains("dark");
  const peak = (dark ? 0.62 : 0.38) * strength;
  const step = Math.max(4, Math.round(4 * dpr)); // device px between dots
  const dot = Math.max(1, Math.round(dpr * 1.4));   // device px per dot side
  const img = ctx.createImageData(W, H);
  const px = img.data;
  for (let y = 0; y + dot <= H; y += step) {
    const w = y / H;
    for (let x = 0; x + dot <= W; x += step) {
      const e = envelope(variant, x / W, w);
      if (e < 0.02) continue;
      const v = e * cloth(x / dpr, y / dpr);
      if (v < 0.04) continue;
      const alpha = Math.round(255 * Math.min(1, v * peak));
      for (let dy = 0; dy < dot; dy++) {
        let o = ((y + dy) * W + x) * 4;
        for (let dx = 0; dx < dot; dx++, o += 4) { px[o] = rgb[0]; px[o + 1] = rgb[1]; px[o + 2] = rgb[2]; px[o + 3] = alpha; }
      }
    }
  }
  ctx.putImageData(img, 0, 0);
}

export function DotField({ variant = "hero", strength = 1, className = "" }: { variant?: DotVariant; strength?: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let raf = 0;
    const redraw = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => draw(el, variant, strength)); };
    redraw();
    const ro = new ResizeObserver(redraw);
    ro.observe(el);
    const mo = new MutationObserver(redraw);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    const mq = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    mq.addEventListener("change", redraw);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); mo.disconnect(); mq.removeEventListener("change", redraw); };
  }, [variant, strength]);
  return <canvas ref={ref} aria-hidden="true" className={`dot-field pointer-events-none absolute block w-full ${className}`} />;
}
