"use client";

import { Callout, Cube, LINE, Laptop, MONO, OK, Shadow, Thread, Tower, ease, hop, onTop, outBack, proj, seg, useClock, viewOf, type V3 } from "./kit";

/* Devices drop, work doesn't. A subagent runs on the MacBook; its lid
   shuts and the MacBook goes quiet. After 30 seconds without a heartbeat
   the job's copy there is only an outline, and the job starts again on
   the desktop. When the MacBook comes back, its stale copy is stopped. */

const MAC = { x: 0, y: 4, w: 7.5, d: 5.5 };
const DESK = { x: 11.5, y: -3, w: 4, d: 5.5, h: 8 };
const HOVER: V3 = [4.6, 9.4, 8.4]; // the job, held over the MacBook, clear of its screen
const SLOT: V3 = [13.5, -0.25, 8];
const LOOP = 11.5;

// Beats, in seconds.
const B = { arrive: 0.6, shut: 2.2, shutEnd: 3.0, ghost: 4.4, fly: 5.0, landed: 6.3, open: 8.4, openEnd: 9.2, stop: 9.5, stopEnd: 10.4, done: 10.1 };

const VIEW = viewOf(
  [
    [MAC.x, MAC.y + MAC.d, 0],
    [MAC.x, MAC.y, 9.6],
    [HOVER[0] - 1, HOVER[1] - 1, HOVER[2] + 2.4],
    [DESK.x + DESK.w, DESK.y, 0],
    [DESK.x, DESK.y, DESK.h + 3],
    [DESK.x + DESK.w, DESK.y + DESK.d, 0],
  ],
  [10, 30, 58, 30],
);

export function DropoutArt() {
  const { ref, t } = useClock(LOOP, 7.4);
  const lid = 90 - 90 * ease(seg(t, B.shut, B.shutEnd)) + 90 * ease(seg(t, B.open, B.openEnd));
  const away = t >= B.shutEnd && t < B.openEnd;

  // The job's copy on the MacBook: running, then an outline, then stopped.
  const onMac = t < B.ghost;
  const ghostOpacity = t < B.stop ? 1 : 1 - seg(t, B.stop, B.stopEnd);
  const arrive = seg(t, 0, B.arrive);
  const macJob: V3 = [HOVER[0], HOVER[1], HOVER[2] + (1 - outBack(arrive)) * 4];

  // The new copy, from where the old one was to the desktop.
  let moved: V3 | null = null;
  if (t >= B.fly && t < B.landed) moved = hop(HOVER, SLOT, seg(t, B.fly, B.landed), 3.5);
  else if (t >= B.landed) moved = [SLOT[0], SLOT[1], SLOT[2] + Math.max(0, Math.sin(t * 2.6)) * 0.1];
  const movedDone = t >= B.done;
  const movedOut = 1 - seg(t, LOOP - 0.5, LOOP);

  // The 30 seconds without a heartbeat, as a ring filling on the floor.
  const wait = seg(t, B.shutEnd, B.ghost);
  const counting = away && t < B.ghost + 0.6;
  const R = 5;

  const tether = (p: V3) => {
    const [x1, y1] = proj(...p);
    const [x2, y2] = proj(p[0], p[1], 0.5);
    return <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={LINE} strokeDasharray="2 3" />;
  };

  return (
    <svg ref={ref} viewBox={VIEW} role="img" aria-label="A job moves to the desktop when the MacBook goes offline" className="block h-auto w-full" fill="none">
      <Thread a={[MAC.x + MAC.w / 2, MAC.y + MAC.d / 2]} b={[DESK.x + DESK.w / 2, DESK.y + DESK.d / 2]} from={MAC} to={DESK} hot={!!moved && t < B.landed} />
      {moved && t < B.landed && <Shadow at={moved} r={1} />}

      <Tower {...DESK} busy={!!moved && t >= B.landed && !movedDone} />
      <Laptop {...MAC} lid={lid} dim={away} lines={onMac ? [["claude", "#8b8b92"], ["writing tests…", "#ececec"]] : [["copy stopped", "#8b8b92"]]} />

      {/* the job on the MacBook, held over it on a dashed tether */}
      {onMac ? (
        <g>
          {tether(macJob)}
          <Cube at={macJob} size={1.9} tint="#d97757" logo="/agents/claudecode-color.svg" state={t < B.shut ? "work" : "idle"} opacity={seg(t, 0, 0.2)} />
        </g>
      ) : (
        <g opacity={ghostOpacity}>
          <Cube at={HOVER} size={1.9} tint="#d97757" state="ghost" />
          {t >= B.stop && (
            <g transform={onTop(HOVER[0] - 0.95, HOVER[1] - 0.95, HOVER[2] + 1.9)} stroke="var(--mut)" strokeWidth={1.5} strokeLinecap="round">
              <line x1={7} y1={7} x2={18} y2={18} />
              <line x1={18} y1={7} x2={7} y2={18} />
            </g>
          )}
        </g>
      )}

      {moved && <Cube at={moved} size={1.9} tint="#d97757" logo="/agents/claudecode-color.svg" state={movedDone ? "done" : t >= B.landed ? "work" : "idle"} opacity={movedOut} />}

      <Callout at={[SLOT[0] - 0.95, SLOT[1] + 0.95, SLOT[2] + 1.9]} dx={-40} dy={-26} show={t >= B.landed && t < B.open}>
        started again here
      </Callout>
      <Callout at={[HOVER[0] + 0.95, HOVER[1] - 0.95, HOVER[2] + 1.9]} dx={36} dy={-18} show={t >= B.openEnd && t < B.stopEnd + 0.3}>
        stale copy stopped
      </Callout>

      <g textAnchor="middle" fontSize={12} style={{ letterSpacing: 0 }}>
        <text x={proj(MAC.x + MAC.w, MAC.y + MAC.d, 0)[0]} y={proj(MAC.x + MAC.w, MAC.y + MAC.d, 0)[1] + 24} fill="var(--hi)" fontWeight={500}>
          macbook
        </text>
        <text x={proj(MAC.x + MAC.w, MAC.y + MAC.d, 0)[0]} y={proj(MAC.x + MAC.w, MAC.y + MAC.d, 0)[1] + 40} fill={away ? "var(--mut)" : OK} fontFamily={MONO} fontSize={10.5}>
          {counting ? `no heartbeat · ${Math.round(wait * 30)}s` : away ? "offline · job moved" : "online"}
        </text>
        {/* the 30 seconds, as a ring filling beside the words */}
        {counting && (
          <g transform={`translate(${proj(MAC.x + MAC.w, MAC.y + MAC.d, 0)[0] - 72} ${proj(MAC.x + MAC.w, MAC.y + MAC.d, 0)[1] + 36.5})`}>
            <circle r={R} stroke={LINE} />
            <circle r={R} stroke="var(--hi)" strokeWidth={1.5} strokeDasharray={`${2 * Math.PI * R * wait} 99`} transform="rotate(-90)" />
          </g>
        )}
        <text x={proj(DESK.x + DESK.w, DESK.y + DESK.d, 0)[0]} y={proj(DESK.x + DESK.w, DESK.y + DESK.d, 0)[1] + 24} fill="var(--hi)" fontWeight={500}>
          desktop
        </text>
      </g>
    </svg>
  );
}
