import { G, Line, Polygon, Text as SvgText } from "react-native-svg";
import { mix } from "../color";
import { Box, Callout, Cube, hop, HOT, IsoFrame, Laptop, MARK, OK, onTop, proj, seg, Shadow, Thread, Tower, useClock, useIso, viewOf, type V3 } from "./kit";

/* The work comes home. Codex finishes on the desktop; what it changed
   lifts off as a sheet of diff lines, flies to your laptop and hovers
   over it while you look at it with mito diff. mito apply drops it into
   your repo. */

const LAP = { x: 0, y: 6, w: 9, d: 6.5 };
const DESK = { x: 12, y: -3, w: 4, d: 5.5, h: 8 };
const JOB: V3 = [14, -0.25, 8];
const OVER: V3 = [4.5, 10.3, 3.4];
const LAND: V3 = [4.5, 10.3, 0.5];
const LOOP = 10.5;
const B = { done: 2.4, lift: 3.0, fly: 3.5, there: 4.8, diff: 5.0, apply: 6.5, drop: 7.4, landed: 7.9, out: 9.6 };

const VIEW = viewOf(
  [
    [LAP.x, LAP.y + LAP.d, 0],
    [LAP.x, LAP.y, 7.4],
    [DESK.x + DESK.w, DESK.y, 0],
    [DESK.x, DESK.y, DESK.h + 4],
    [DESK.x + DESK.w, DESK.y + DESK.d, 0],
  ],
  [10, 30, 46, 30],
);

const typed = (s: string, t: number, at: number) => s.slice(0, Math.max(0, Math.floor((t - at) / 0.04)));

function Sheet({ at: [x, y, z], opacity }: { at: V3; opacity: number }) {
  const c = useIso();
  const [w, d] = [1.9, 1.4];
  const rows: [number, string][] = [
    [22, OK],
    [30, OK],
    [14, HOT],
    [26, OK],
    [18, c.chip2],
  ];
  return (
    <G opacity={opacity}>
      <Box from={[x - w, y - d, z]} to={[x + w, y + d, z + 0.16]} top={c.panel} />
      <G transform={onTop(x - w + 0.35, y - d + 0.3, z + 0.16)} strokeLinecap="round" strokeWidth={2}>
        {rows.map(([len, c], i) => (
          <Line key={i} x1={0} x2={len} y1={3 + i * 6} y2={3 + i * 6} stroke={c} />
        ))}
      </G>
    </G>
  );
}

export function PatchArt({ run = true }: { run?: boolean }) {
  const t = useClock(LOOP, 5.6, run);
  return (
    <IsoFrame view={VIEW} t={t} label="A finished job's changes come back to your laptop">
      <Patch t={t} />
    </IsoFrame>
  );
}

function Patch({ t }: { t: number }) {
  const c = useIso();
  const out = 1 - seg(t, B.out, LOOP);

  let sheet: V3 | null = null;
  const top: V3 = [JOB[0], JOB[1], JOB[2] + 1.9];
  if (t >= B.lift && t < B.fly) sheet = [top[0], top[1], top[2] + seg(t, B.lift, B.fly) * 1.4];
  else if (t >= B.fly && t < B.there) sheet = hop([top[0], top[1], top[2] + 1.4], OVER, seg(t, B.fly, B.there), 3);
  else if (t >= B.there && t < B.drop) sheet = [OVER[0], OVER[1], OVER[2] + Math.sin(t * 2.4) * 0.12];
  else if (t >= B.drop && t < B.landed) sheet = [OVER[0], OVER[1], OVER[2] + (LAND[2] - OVER[2]) * seg(t, B.drop, B.landed)];
  const sheetOpacity = t < B.landed ? 1 : 0;

  let lines: [string, string][] = [["$ mito agent codex", "#8b8b92"], ["→ on desktop", OK]];
  if (t >= B.done) lines = [["codex: done", "#ececec"], ["3 files changed", "#8b8b92"]];
  if (t >= B.diff) lines = [[`$ ${typed("mito diff 7f3a", t, B.diff)}`, "#ececec"], ...(t > B.diff + 0.7 ? ([["+42 −7 · 3 files", "#8b8b92"]] as [string, string][]) : [])];
  if (t >= B.apply) lines = [["+42 −7 · 3 files", "#8b8b92"], [`$ ${typed("mito apply 7f3a", t, B.apply)}`, "#ececec"]];
  if (t >= B.landed) lines = [["$ mito apply 7f3a", "#8b8b92"], ["✓ applied", OK]];

  // Dashed drops from the hovering sheet's corners to where it will land.
  const drops = t >= B.there && t < B.landed && sheet && (
    <G stroke={c.line} strokeDasharray="2 3">
      {[
        [-1.9, 1.4],
        [1.9, 1.4],
        [1.9, -1.4],
      ].map(([dx, dy]) => {
        const [x1, y1] = proj(sheet![0] + dx, sheet![1] + dy, sheet![2]);
        const [x2, y2] = proj(LAND[0] + dx, LAND[1] + dy, LAND[2]);
        return <Line key={`${dx}${dy}`} x1={x1} y1={y1} x2={x2} y2={y2} />;
      })}
    </G>
  );

  return (
    <G>
      <Thread a={[LAP.x + LAP.w / 2, LAP.y + LAP.d / 2]} b={[DESK.x + DESK.w / 2, DESK.y + DESK.d / 2]} from={LAP} to={DESK} hot={t >= B.fly && t < B.there} />
      {sheet && t >= B.fly && t < B.there && <Shadow at={sheet} r={1.6} />}

      <Tower {...DESK} busy={t < B.done} />
      <Laptop {...LAP} lines={lines} />
      {t >= B.landed && t < B.out + 0.6 && (
        <G opacity={1 - seg(t, B.landed + 0.8, B.out)}>
          <Polygon points={[[-1.9, -1.4], [1.9, -1.4], [1.9, 1.4], [-1.9, 1.4]].map(([dx, dy]) => proj(LAND[0] + dx, LAND[1] + dy, LAND[2]).join(",")).join(" ")} fill={mix(OK, 22, "transparent")} />
        </G>
      )}

      {t < B.out + 0.6 && <Cube at={JOB} size={1.9} tint="#7b7ff5" logo={MARK.codex} state={t < B.done ? "work" : "done"} opacity={out * (t > B.landed ? 1 - seg(t, B.landed, B.landed + 0.6) : 1)} />}
      {drops}
      {sheet && <Sheet at={sheet} opacity={sheetOpacity} />}

      <Callout at={[OVER[0] + 1.9, OVER[1] - 1.4, OVER[2] + 0.16]} dx={46} dy={-30} show={t >= B.there && t < B.landed}>
        what codex changed
      </Callout>

      <G textAnchor="middle" fontSize={12} fontWeight="500" fill={c.hi}>
        <SvgText x={proj(LAP.x + LAP.w, LAP.y + LAP.d, 0)[0]} y={proj(LAP.x + LAP.w, LAP.y + LAP.d, 0)[1] + 24}>
          your laptop
        </SvgText>
        <SvgText x={proj(DESK.x + DESK.w, DESK.y + DESK.d, 0)[0]} y={proj(DESK.x + DESK.w, DESK.y + DESK.d, 0)[1] + 24}>
          desktop
        </SvgText>
      </G>
    </G>
  );
}
