import { Callout, Cube, Laptop, MONO, OK, Shadow, Thread, Tower, hop, onTop, outBack, proj, seg, useClock, viewOf, type V3 } from "./iso/kit";

/* How signing in on another device works, in the website's isometric style.
   Your laptop on the left, the device on the right, a private terminal
   between them. The terminal opens on the device; Claude's sign-in link
   comes to your laptop, where you approve it; the one-time code goes back;
   and the login is saved inside the device. Nothing is left on the laptop
   or on the way. */

const LAP = { x: 0, y: 4, w: 7.5, d: 5.5 };
const DEV = { x: 13, y: -2, w: 4, d: 5.5, h: 8 };
const OVER_LAP: V3 = [4.6, 9.4, 8.4];
const ON_DEV: V3 = [15, 0.75, 8];
const LOOP = 13;

// Beats, in seconds.
const B = { term: 0.8, termIn: 2.4, link: 3.6, linkIn: 5.1, code: 6.8, codeIn: 8.3, key: 9.4, keyIn: 10.4, fade: 12.5 };

export const SIGN_IN_STEPS = (device: string) => [
  { title: "A private terminal opens", text: `Claude Code starts on ${device}. What it prints reaches you and isn't recorded anywhere.` },
  { title: "You approve in your browser", text: "Claude shows a sign-in link. Open it on this computer and sign in to your Claude account as usual." },
  { title: "The code goes back once", text: `You paste the one-time code into the terminal. It's used once, to finish signing in on ${device}.` },
  { title: "The login stays on the device", text: `Claude saves it in ${device}'s own files. It never comes back here or to the coordinator.` },
];

export const stepAt = (t: number) => (t < B.link ? 0 : t < B.code ? 1 : t < B.key ? 2 : 3);

const VIEW = viewOf(
  [
    [LAP.x, LAP.y + LAP.d, 0],
    [LAP.x, LAP.y, 9.6],
    [OVER_LAP[0] - 1, OVER_LAP[1] - 1, OVER_LAP[2] + 2.4],
    [DEV.x + DEV.w, DEV.y, 0],
    [DEV.x, DEV.y, DEV.h + 3],
    [DEV.x + DEV.w, DEV.y + DEV.d, 0],
  ],
  [14, 150, 52, 150], // room at the sides for the callouts
);

const INK = "ink";
const LINK = "#6fa8ff";
const CODE = "#ff7a45";

export function SignInScene({ device }: { device: string }) {
  const { ref, t } = useClock(LOOP, 10.8);
  const step = stepAt(t);
  const steps = SIGN_IN_STEPS(device);

  const fade = 1 - seg(t, B.fade, LOOP);
  const termUp = t >= B.term;
  const term: V3 | null = !termUp ? null : t < B.termIn ? hop(OVER_LAP, ON_DEV, seg(t, B.term, B.termIn), 3.2) : [ON_DEV[0] - 1.2, ON_DEV[1] + 1.2, ON_DEV[2]];
  const link: V3 | null = t >= B.link && t < B.linkIn ? hop(ON_DEV, OVER_LAP, seg(t, B.link, B.linkIn), 3.6) : null;
  const linkHere = t >= B.linkIn && t < B.code + 0.2;
  const code: V3 | null = t >= B.code && t < B.codeIn ? hop(OVER_LAP, ON_DEV, seg(t, B.code, B.codeIn), 3.6) : null;
  const rise = seg(t, B.key, B.keyIn);
  const key: V3 | null = t >= B.key ? [ON_DEV[0] + 0.4, ON_DEV[1] - 0.4, ON_DEV[2] - 2.2 + outBack(rise) * 2.4] : null;
  const signedIn = t >= B.keyIn;

  const screen: [string, string][] =
    // Short lines: the laptop's screen fits about sixteen characters.
    step === 0 ? [["mitochondria", "#8b8b92"], ["opening terminal", "#ececec"]]
    : step === 1 ? [["claude.ai", "#8b8b92"], ["approve sign-in", "#ececec"]]
    : step === 2 ? [["claude.ai", "#8b8b92"], ["code copied", "#ececec"]]
    : [["mitochondria", "#8b8b92"], ["signed in", OK]];

  const [lx, ly] = proj(LAP.x + LAP.w, LAP.y + LAP.d, 0);
  const [dx, dy] = proj(DEV.x + DEV.w, DEV.y + DEV.d, 0);

  return (
    <div>
    <svg ref={ref} viewBox={VIEW} role="img" aria-label={`Signing Claude Code in on ${device}`} className="iso block h-auto w-full" fill="none">
      <Thread a={[LAP.x + LAP.w / 2, LAP.y + LAP.d / 2]} b={[DEV.x + DEV.w / 2, DEV.y + DEV.d / 2]} from={LAP} to={DEV} hot={termUp && !signedIn} />
      {(link || code) && <Shadow at={(link ?? code)!} r={0.8} />}

      <Tower {...DEV} busy={termUp && !signedIn} />
      <Laptop {...LAP} lines={screen} />

      <g opacity={fade}>
        {/* the terminal, sitting on the device once it's open */}
        {term && <Cube at={term} size={1.5} tint={INK} state={signedIn ? "idle" : "work"} />}
        {link && <Cube at={link} size={1.1} tint={LINK} />}
        {linkHere && <Cube at={OVER_LAP} size={1.1} tint={LINK} state="work" />}
        {code && <Cube at={code} size={1.1} tint={CODE} />}
        {key && <Cube at={key} size={1.5} tint={OK} state={signedIn ? "done" : "idle"} opacity={seg(t, B.key, B.key + 0.3)} />}
        {/* nothing left on the laptop: where the link and code were, only an outline */}
        {signedIn && (
          <g opacity={0.9}>
            <Cube at={OVER_LAP} size={1.1} tint={LINK} state="ghost" />
            <g transform={onTop(OVER_LAP[0] - 0.55, OVER_LAP[1] - 0.55, OVER_LAP[2] + 1.1)} stroke="var(--mut)" strokeWidth={1.3} strokeLinecap="round">
              <line x1={4} y1={4} x2={10.5} y2={10.5} />
              <line x1={10.5} y1={4} x2={4} y2={10.5} />
            </g>
          </g>
        )}
      </g>

      <Callout at={[ON_DEV[0] - 1.2, ON_DEV[1] + 1.95, ON_DEV[2] + 1.5]} dx={-46} dy={-30} show={t >= B.termIn && t < B.link}>
        private terminal · not recorded
      </Callout>
      <Callout at={[OVER_LAP[0] + 0.55, OVER_LAP[1] - 0.55, OVER_LAP[2] + 1.1]} dx={40} dy={-22} show={linkHere}>
        sign-in link, opened here
      </Callout>
      <Callout at={[ON_DEV[0], ON_DEV[1] + 0.55, ON_DEV[2] + 0.6]} dx={-50} dy={-34} show={t >= B.codeIn && t < B.key + 0.2}>
        one-time code, used once
      </Callout>
      <Callout at={[ON_DEV[0] + 0.4, ON_DEV[1] - 0.4, ON_DEV[2] + 1.6]} dx={34} dy={-26} show={signedIn && t < B.fade}>
        login saved here
      </Callout>
      <Callout at={[OVER_LAP[0] - 0.55, OVER_LAP[1] + 0.55, OVER_LAP[2]]} dx={-30} dy={-28} show={signedIn && t < B.fade}>
        nothing kept here
      </Callout>

      <g textAnchor="middle" fontSize={12} style={{ letterSpacing: 0 }}>
        <text x={lx} y={ly + 24} fill="var(--hi)" fontWeight={500}>this computer</text>
        <text x={lx} y={ly + 40} fill="var(--mut)" fontFamily={MONO} fontSize={10.5}>{step === 1 ? "browser · approve" : step === 2 ? "copy the code" : "your browser"}</text>
        <text x={dx} y={dy + 24} fill="var(--hi)" fontWeight={500}>{device}</text>
        <text x={dx} y={dy + 40} fill={signedIn ? OK : "var(--mut)"} fontFamily={MONO} fontSize={10.5}>{signedIn ? "claude · signed in" : termUp ? "claude · signing in" : "claude · not signed in"}</text>
      </g>
    </svg>
    <ol className="mt-3 grid grid-cols-4 gap-2" aria-label="How it works">
      {steps.map((s, i) => (
        <li key={s.title} className={`signin-step ${i === step ? "on" : ""}`} aria-current={i === step ? "step" : undefined}>
          <span className="font-mono text-[10.5px] text-faint">0{i + 1}</span>
          <div className="mt-1 text-[12.5px] font-medium leading-snug">{s.title}</div>
          <p className="mt-1 text-[11.5px] leading-snug text-muted">{s.text}</p>
        </li>
      ))}
    </ol>
    </div>
  );
}
