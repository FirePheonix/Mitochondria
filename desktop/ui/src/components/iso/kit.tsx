import { useEffect, useRef, useState, type ReactNode } from "react";

/* Isometric drawing kit, the same one the website's 3D scenes use (its
   colour names are mapped onto the app's theme by `.iso` in styles.css). A point in a small 3D
   grid (x runs down-right, y down-left, z straight up) becomes a 2D point
   with one projection; a box is its three visible faces, in tones mixed
   from the page's own colours so they follow light and dark. Anything that
   isn't there any more is drawn dashed. */

export const S = 13;
export type V3 = [number, number, number];

export const proj = (x: number, y: number, z: number): [number, number] => [(x - y) * 0.866 * S, (x + y) * 0.5 * S - z * S];
export const pts = (...v: V3[]) => v.map((p) => proj(...p).map((n) => n.toFixed(1)).join(",")).join(" ");

/** Lays a 2D drawing on a plane through `o`, its x along `u` and y along `v`
 *  (one drawing unit is 1/S of a grid unit). */
export function onPlane(o: V3, u: V3, v: V3) {
  const [e, f] = proj(...o);
  const a = (u[0] - u[1]) * 0.866;
  const b = (u[0] + u[1]) * 0.5 - u[2];
  const c = (v[0] - v[1]) * 0.866;
  const d = (v[0] + v[1]) * 0.5 - v[2];
  return `matrix(${a.toFixed(4)} ${b.toFixed(4)} ${c.toFixed(4)} ${d.toFixed(4)} ${e.toFixed(1)} ${f.toFixed(1)})`;
}
export const onTop = (x: number, y: number, z: number) => onPlane([x, y, z], [1, 0, 0], [0, 1, 0]);
export const onFront = (x: number, y: number, z: number) => onPlane([x, y, z], [1, 0, 0], [0, 0, -1]);

export const LINE = "color-mix(in oklab, var(--hi) 28%, transparent)";
export const FACE = {
  top: "color-mix(in oklab, var(--hi) 3%, var(--panel))",
  right: "color-mix(in oklab, var(--hi) 15%, var(--panel))",
  front: "color-mix(in oklab, var(--hi) 8%, var(--panel))",
};
export const SCREEN = "#0e0e10";
export const OK = "#34c77b";
export const HOT = "#e2583e";
export const MONO = "var(--font-mono), ui-monospace, monospace";

export const clamp = (t: number) => Math.min(1, Math.max(0, t));
export const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
export const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const outBack = (t: number) => 1 + 2.2 * Math.pow(t - 1, 3) + 1.2 * Math.pow(t - 1, 2);
export const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
/** A hop from `a` to `b`, `h` grid units high at its top. */
export const hop = (a: V3, b: V3, u: number, h: number): V3 => {
  const e = ease(u);
  return [lerp(a[0], b[0], e), lerp(a[1], b[1], e), lerp(a[2], b[2], e) + Math.sin(Math.PI * e) * h];
};

/* ---------------- shapes ---------------- */

export function Box({
  from: [x0, y0, z0],
  to: [x1, y1, z1],
  top = FACE.top,
  right = FACE.right,
  front = FACE.front,
  stroke = LINE,
  dashed = false,
}: {
  from: V3;
  to: V3;
  top?: string;
  right?: string;
  front?: string;
  stroke?: string;
  dashed?: boolean;
}) {
  return (
    <g stroke={stroke} strokeLinejoin="round" strokeWidth={1} strokeDasharray={dashed ? "3 3.5" : undefined}>
      <polygon fill={dashed ? "none" : right} points={pts([x1, y0, z1], [x1, y1, z1], [x1, y1, z0], [x1, y0, z0])} />
      <polygon fill={dashed ? "none" : front} points={pts([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0])} />
      <polygon fill={dashed ? "none" : top} points={pts([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1])} />
    </g>
  );
}

/** A flat rectangle on the plane z. */
export function Flat({ x0, y0, x1, y1, z, fill, stroke, dashed }: { x0: number; y0: number; x1: number; y1: number; z: number; fill?: string; stroke?: string; dashed?: boolean }) {
  return <polygon points={pts([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z])} fill={fill ?? "none"} stroke={stroke} strokeDasharray={dashed ? "3 3.5" : undefined} />;
}

export type CubeState = "work" | "idle" | "done" | "ghost";

/** An agent: a cube in its own tint with its mark on top. */
export function Cube({
  at: [x, y, z],
  size = 1.8,
  tint,
  logo,
  state = "idle",
  opacity = 1,
}: {
  at: V3;
  size?: number;
  tint: string;
  logo?: string;
  state?: CubeState;
  opacity?: number;
}) {
  const h = size / 2;
  const L = size * S;
  if (state === "ghost")
    return (
      <g opacity={opacity}>
        <Box from={[x - h, y - h, z]} to={[x + h, y + h, z + size]} dashed stroke={LINE} />
      </g>
    );
  const t = state === "done" ? OK : tint;
  const ink = tint === "ink";
  const top = ink ? "color-mix(in oklab, var(--hi) 88%, var(--panel))" : `color-mix(in oklab, ${t} ${state === "done" ? 34 : 18}%, var(--panel))`;
  const right = ink ? "color-mix(in oklab, var(--hi) 70%, var(--panel))" : `color-mix(in oklab, ${t} 34%, color-mix(in oklab, var(--hi) 12%, var(--panel)))`;
  const front = ink ? "color-mix(in oklab, var(--hi) 78%, var(--panel))" : `color-mix(in oklab, ${t} 25%, color-mix(in oklab, var(--hi) 6%, var(--panel)))`;
  const edge = ink ? "color-mix(in oklab, var(--hi) 60%, transparent)" : `color-mix(in oklab, ${t} 50%, transparent)`;
  return (
    <g opacity={opacity}>
      <Box from={[x - h, y - h, z]} to={[x + h, y + h, z + size]} top={top} right={right} front={front} stroke={edge} />
      <g transform={onTop(x - h, y - h, z + size)}>
        {state === "done" ? (
          <path d={`M ${L * 0.3} ${L * 0.52} L ${L * 0.45} ${L * 0.66} L ${L * 0.72} ${L * 0.36}`} stroke={OK} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        ) : (
          logo && <image href={logo} x={L * 0.25} y={L * 0.25} width={L * 0.5} height={L * 0.5} />
        )}
        {state === "work" && (
          <circle cx={L / 2} cy={L / 2} r={L * 0.42} fill="none" stroke={ink ? "var(--bg)" : t} strokeWidth={1.4} strokeDasharray={`${L * 0.55} ${L * 2.2}`} strokeLinecap="round">
            <animateTransform attributeName="transform" type="rotate" from={`0 ${L / 2} ${L / 2}`} to={`360 ${L / 2} ${L / 2}`} dur="1.1s" repeatCount="indefinite" />
          </circle>
        )}
      </g>
    </g>
  );
}

/** A laptop whose lid turns on its hinge: 90 is open, 0 is shut. Lines of
 *  text show on the screen while it faces you. */
export function Laptop({
  x,
  y,
  w,
  d,
  lid = 90,
  lines = [],
  hot = false,
  dim = false,
}: {
  x: number;
  y: number;
  w: number;
  d: number;
  lid?: number;
  lines?: [string, string][];
  hot?: boolean;
  dim?: boolean;
}) {
  const SH = 5.6;
  const B = 0.5;
  const a = (lid * Math.PI) / 180;
  const top = (xx: number): V3 => [xx, y + SH * Math.cos(a), B + SH * Math.sin(a)];
  const hinge = (xx: number): V3 => [xx, y, B];
  // The lid's back, 0.3 behind its screen.
  const back = ([px_, py, pz]: V3): V3 => [px_, py - 0.3 * Math.sin(a), pz + 0.3 * Math.cos(a)];
  // Which side of the lid faces you: the screen while it's more open than 45°.
  const screenSide = Math.sin(a) - Math.cos(a) > 0;
  const inset = 0.35;
  const sTop = (xx: number): V3 => [xx, y + (SH - inset) * Math.cos(a), B + (SH - inset) * Math.sin(a)];
  const sBot = (xx: number): V3 => [xx, y + 0.35 * Math.cos(a), B + 0.35 * Math.sin(a)];
  return (
    <g opacity={dim ? 0.55 : 1}>
      <Box from={[x, y, 0]} to={[x + w, y + d, B]} stroke={hot ? `color-mix(in oklab, ${HOT} 55%, transparent)` : LINE} />
      <Flat x0={x + 0.7} y0={y + 0.9} x1={x + w - 0.7} y1={y + 3.7} z={B} fill="var(--chip-2)" />
      <Flat x0={x + w / 2 - 1.3} y0={y + 4.3} x1={x + w / 2 + 1.3} y1={y + d - 0.5} z={B} fill="var(--chip-2)" />
      {/* the lid: its two visible edges, then the face toward you */}
      <polygon points={pts(top(x), top(x + w), back(top(x + w)), back(top(x)))} fill={FACE.top} stroke={LINE} />
      <polygon points={pts(hinge(x + w), top(x + w), back(top(x + w)), back(hinge(x + w)))} fill={FACE.right} stroke={LINE} />
      {screenSide ? (
        <polygon points={pts(hinge(x), hinge(x + w), top(x + w), top(x))} fill={FACE.front} stroke={LINE} />
      ) : (
        <polygon points={pts(back(hinge(x)), back(hinge(x + w)), back(top(x + w)), back(top(x)))} fill={FACE.top} stroke={LINE} />
      )}
      {screenSide && (
        <>
          <polygon points={pts(sBot(x + inset), sBot(x + w - inset), sTop(x + w - inset), sTop(x + inset))} fill={SCREEN} />
          <g transform={onPlane(sTop(x + 0.75), [1, 0, 0], [0, -Math.cos(a), -Math.sin(a)])} fontFamily={MONO} fontSize={8} style={{ letterSpacing: 0 }}>
            {lines.map(([text, color], i) => (
              <text key={i} y={12 + i * 12} fill={color}>
                {text}
              </text>
            ))}
          </g>
        </>
      )}
    </g>
  );
}

export function Tower({ x, y, w, d, h, busy = false, dim = false }: { x: number; y: number; w: number; d: number; h: number; busy?: boolean; dim?: boolean }) {
  return (
    <g opacity={dim ? 0.55 : 1}>
      <Box from={[x, y, 0]} to={[x + w, y + d, h]} />
      <g transform={onFront(x, y + d, h)} stroke={LINE} strokeLinecap="round">
        {[0, 1, 2, 3, 4].map((i) => (
          <line key={i} x1={S * 0.8} x2={S * (w - 0.8)} y1={S * (1.4 + i * 0.45)} y2={S * (1.4 + i * 0.45)} />
        ))}
        <circle cx={S * (w - 0.8)} cy={S * 0.65} r={2.2} fill={busy ? OK : "var(--chip-2)"} stroke="none" />
      </g>
    </g>
  );
}

export function Phone({ x, y, w, d, h, busy = false, dim = false }: { x: number; y: number; w: number; d: number; h: number; busy?: boolean; dim?: boolean }) {
  return (
    <g opacity={dim ? 0.55 : 1}>
      <Box from={[x, y, 0]} to={[x + w, y + d, h]} />
      <Flat x0={x + 0.22} y0={y + 0.3} x1={x + w - 0.22} y1={y + d - 0.3} z={h} fill={busy ? "#16191c" : SCREEN} />
    </g>
  );
}

type Rect = { x: number; y: number; w: number; d: number };

// Where the segment a→b leaves rectangle r (a inside), as a fraction of it.
function exitAt(a: [number, number], b: [number, number], r: Rect, pad: number) {
  let u = 1;
  const lo = [r.x - pad, r.y - pad];
  const hi = [r.x + r.w + pad, r.y + r.d + pad];
  for (const i of [0, 1]) {
    const dv = b[i] - a[i];
    if (dv > 0) u = Math.min(u, (hi[i] - a[i]) / dv);
    else if (dv < 0) u = Math.min(u, (lo[i] - a[i]) / dv);
  }
  return Math.max(0, u);
}

/** A thread on the floor between two devices, from the edge of one to the
 *  edge of the other (never under either); marches while `hot`. */
export function Thread({ a, b, from, to, hot = false }: { a: [number, number]; b: [number, number]; from?: Rect; to?: Rect; hot?: boolean }) {
  const u0 = from ? exitAt(a, b, from, 0.5) : 0;
  const u1 = to ? 1 - exitAt(b, a, to, 0.5) : 1;
  const at = (u: number) => proj(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, 0);
  const [x1, y1] = at(u0);
  const [x2, y2] = at(u1);
  return <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={hot ? "var(--hi)" : LINE} strokeOpacity={hot ? 0.6 : 1} strokeWidth={1.2} strokeDasharray="3 5" className={hot ? "iso-thread" : undefined} />;
}

/** A cube's or card's shadow on the floor. */
export function Shadow({ at: [x, y], r, opacity = 1 }: { at: V3; r: number; opacity?: number }) {
  return (
    <g opacity={0.07 * opacity}>
      <Flat x0={x - r} y0={y - r} x1={x + r} y1={y + r} z={0} fill="var(--hi)" />
    </g>
  );
}

/** A device's name and memory, on the floor in front of it. */
export function Label({ at, name, sub, pct, warn = false }: { at: V3; name: string; sub: string; pct: number; warn?: boolean }) {
  const [cx, cy] = proj(...at);
  return (
    <g transform={`translate(${cx.toFixed(1)} ${(cy + 24).toFixed(1)})`} textAnchor="middle" style={{ letterSpacing: 0 }}>
      <text fontSize={12.5} fontWeight={500} fill="var(--hi)">
        {name}
      </text>
      <text y={16} fontSize={10.5} fontFamily={MONO} fill={warn ? HOT : "var(--mut)"}>
        {sub}
      </text>
      <rect x={-28} y={24} width={56} height={3} rx={1.5} fill="var(--chip-2)" />
      <rect x={-28} y={24} width={56 * clamp(pct)} height={3} rx={1.5} fill={warn ? HOT : "var(--hi)"} opacity={warn ? 1 : 0.7} />
    </g>
  );
}

/** A pencilled note: a short dashed leader from a point, then the words. */
export function Callout({ at, dx, dy, children, show = true }: { at: V3; dx: number; dy: number; children: ReactNode; show?: boolean }) {
  const [x, y] = proj(...at);
  const right = dx >= 0;
  return (
    <g style={{ opacity: show ? 1 : 0, transition: "opacity .4s ease" }}>
      <circle cx={x} cy={y} r={2} fill="var(--mut)" />
      <path d={`M ${x} ${y} L ${x + dx * 0.6} ${y + dy} L ${x + dx} ${y + dy}`} stroke="var(--mut)" strokeOpacity={0.7} strokeDasharray="2 3" fill="none" />
      <text x={x + dx + (right ? 5 : -5)} y={y + dy + 3.5} textAnchor={right ? "start" : "end"} fontFamily={MONO} fontSize={10.5} fill="var(--mut)" style={{ letterSpacing: 0 }}>
        {children}
      </text>
    </g>
  );
}

/** Heat coming off something working too hard. */
export function Heat({ at, show }: { at: V3; show: boolean }) {
  const [x, y] = proj(...at);
  return (
    <g transform={`translate(${x} ${y})`} stroke={HOT} strokeWidth={1.4} strokeLinecap="round" fill="none" style={{ opacity: show ? 0.9 : 0, transition: "opacity .5s ease" }}>
      {[-22, 0, 22].map((dx, i) => (
        <path key={dx} d={`M ${dx} 0 q 5 -6 0 -12 q -5 -6 0 -12`}>
          <animateTransform attributeName="transform" type="translate" values="0 4; 0 -10" dur="1.3s" begin={`${i * 0.35}s`} repeatCount="indefinite" />
          <animate attributeName="opacity" values="0;1;0" dur="1.3s" begin={`${i * 0.35}s`} repeatCount="indefinite" />
        </path>
      ))}
    </g>
  );
}

/* ---------------- the clock ---------------- */

/** A looping clock in seconds that runs only while its drawing is on
 *  screen, and rests on `still` for reduced motion. `seek` jumps it. */
export function useClock(loop: number, still: number) {
  const ref = useRef<SVGSVGElement>(null);
  const clock = useRef(still);
  const [t, setT] = useState(still);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      el.pauseAnimations();
      return;
    }
    let raf = 0;
    let last = 0;
    const frame = (now: number) => {
      if (last) clock.current = (clock.current + Math.min(0.1, (now - last) / 1000)) % loop;
      last = now;
      setT(clock.current);
      raf = requestAnimationFrame(frame);
    };
    const io = new IntersectionObserver(([e]) => {
      cancelAnimationFrame(raf);
      last = 0;
      if (e.isIntersecting) {
        el.unpauseAnimations();
        raf = requestAnimationFrame(frame);
      } else el.pauseAnimations();
    });
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [loop]);

  const seek = (v: number) => {
    clock.current = v;
    setT(v);
  };
  return { ref, t, seek };
}

/** A viewBox that holds every point given, plus padding. */
export function viewOf(points: V3[], pad: [number, number, number, number]) {
  const p = points.map((v) => proj(...v));
  const xs = p.map((q) => q[0]);
  const ys = p.map((q) => q[1]);
  const [top, right, bottom, left] = pad;
  const x0 = Math.min(...xs) - left;
  const y0 = Math.min(...ys) - top;
  return `${x0.toFixed(0)} ${y0.toFixed(0)} ${(Math.max(...xs) + right - x0).toFixed(0)} ${(Math.max(...ys) + bottom - y0).toFixed(0)}`;
}
