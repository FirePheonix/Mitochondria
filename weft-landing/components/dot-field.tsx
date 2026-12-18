"use client";

import { useEffect, useRef } from "react";

/**
 * The halftone field from the desktop app: an even grid of tiny dots whose
 * brightness follows a few slow folded bands, laid out in device pixels so
 * every dot is crisp. "sides" keeps the middle clear for a centred heading.
 */
type Variant = "sides" | "band";

const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function envelope(v: Variant, u: number, w: number): number {
  if (v === "sides") return smooth(0.1, 0.46, Math.abs(u - 0.5)) * smooth(1.0, 0.25, w);
  return smooth(0, 0.35, w) * smooth(1, 0.6, w);
}

function cloth(x: number, y: number): number {
  const f1 = (x * 0.8 - y * 0.6) / 110 + 1.3 * Math.sin(y / 210 + x / 520);
  const f2 = (x * 0.42 + y * 0.91) / 170 + 0.9 * Math.sin(x / 330 - y / 260);
  const a = 0.5 + 0.5 * Math.sin(f1);
  const b = 0.5 + 0.5 * Math.sin(f2 + 1.1);
  return smooth(0.42, 1.05, a * 0.72 + b * 0.42);
}

function draw(canvas: HTMLCanvasElement, variant: Variant) {
  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const W = Math.max(1, Math.round(rect.width * dpr));
  const H = Math.max(1, Math.round(rect.height * dpr));
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const light = document.documentElement.dataset.theme === "light";
  const rgb = light ? [18, 18, 17] : [255, 255, 245];
  const peak = light ? 0.32 : 0.55;
  const step = Math.max(4, Math.round(4 * dpr));
  const dot = Math.max(1, Math.round(dpr * 1.4));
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
        for (let dx = 0; dx < dot; dx++, o += 4) {
          px[o] = rgb[0];
          px[o + 1] = rgb[1];
          px[o + 2] = rgb[2];
          px[o + 3] = alpha;
        }
      }
    }
  }
  ctx.putImageData(img, 0, 0);
}

export function DotField({ variant = "sides", className = "" }: { variant?: Variant; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let raf = 0;
    const redraw = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => draw(el, variant));
    };
    redraw();
    const ro = new ResizeObserver(redraw);
    ro.observe(el);
    const mo = new MutationObserver(redraw);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      mo.disconnect();
    };
  }, [variant]);
  return <canvas ref={ref} aria-hidden="true" className={`dot-field pointer-events-none absolute block w-full ${className}`} />;
}
