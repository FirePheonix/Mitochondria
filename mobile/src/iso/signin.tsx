// How signing in on another device works, from the phone, in the same
// isometric style as the desktop's (desktop/ui/src/components/SignInScene.tsx).
// The phone on the left, the device on the right, a private terminal between
// them. The terminal opens on the device; Claude's sign-in link comes to the
// phone, where you approve it; the one-time code goes back; and the login is
// saved inside the device. Nothing is left on the phone or on the way.
import { Text, View } from "react-native";
import { G, Line, Text as SvgText } from "react-native-svg";
import { useTheme } from "../theme";
import { Callout, Cube, hop, IsoFrame, MONO, OK, onTop, outBack, Phone, proj, seg, Shadow, Thread, Tower, useClock, useIso, viewOf, type V3 } from "./kit";

const PH = { x: 1.5, y: 5, w: 2.8, d: 5.2, h: 0.32 };
const DEV = { x: 11, y: -2, w: 4, d: 5.5, h: 8 };
const OVER_PH: V3 = [2.9, 7.6, 4.2];
const ON_DEV: V3 = [13, 0.75, 8];
const LOOP = 13;
const B = { term: 0.8, termIn: 2.4, link: 3.6, linkIn: 5.1, code: 6.8, codeIn: 8.3, key: 9.4, keyIn: 10.4, fade: 12.5 };

export const SIGN_IN_STEPS = (device: string) => [
  { title: "A private terminal opens", text: `Claude Code starts on ${device}. What it prints reaches you and isn't recorded anywhere.` },
  { title: "You approve on this phone", text: "Claude shows a sign-in link. Open it here and sign in to your Claude account as usual." },
  { title: "The code goes back once", text: `You paste the one-time code into the terminal. It's used once, to finish signing in on ${device}.` },
  { title: "The login stays on the device", text: `Claude saves it in ${device}'s own files. It never comes back here or to the coordinator.` },
];

export const stepAt = (t: number) => (t < B.link ? 0 : t < B.code ? 1 : t < B.key ? 2 : 3);

const VIEW = viewOf(
  [
    [PH.x, PH.y + PH.d, 0],
    [OVER_PH[0] - 1, OVER_PH[1] - 1, OVER_PH[2] + 2.4],
    [DEV.x + DEV.w, DEV.y, 0],
    [DEV.x, DEV.y, DEV.h + 3],
    [DEV.x + DEV.w, DEV.y + DEV.d, 0],
  ],
  [14, 40, 52, 40],
);

const LINK = "#6fa8ff";
const CODE = "#ff7a45";

function Scene({ t, device }: { t: number; device: string }) {
  const c = useIso();
  const step = stepAt(t);
  const fade = 1 - seg(t, B.fade, LOOP);
  const termUp = t >= B.term;
  const term: V3 | null = !termUp ? null : t < B.termIn ? hop(OVER_PH, ON_DEV, seg(t, B.term, B.termIn), 3.2) : [ON_DEV[0] - 1.2, ON_DEV[1] + 1.2, ON_DEV[2]];
  const link: V3 | null = t >= B.link && t < B.linkIn ? hop(ON_DEV, OVER_PH, seg(t, B.link, B.linkIn), 3.6) : null;
  const linkHere = t >= B.linkIn && t < B.code + 0.2;
  const code: V3 | null = t >= B.code && t < B.codeIn ? hop(OVER_PH, ON_DEV, seg(t, B.code, B.codeIn), 3.6) : null;
  const rise = seg(t, B.key, B.keyIn);
  const key: V3 | null = t >= B.key ? [ON_DEV[0] + 0.4, ON_DEV[1] - 0.4, ON_DEV[2] - 2.2 + outBack(rise) * 2.4] : null;
  const signedIn = t >= B.keyIn;
  const [lx, ly] = proj(PH.x + PH.w, PH.y + PH.d, 0);
  const [dx, dy] = proj(DEV.x + DEV.w, DEV.y + DEV.d, 0);
  return (
    <G>
      <Thread a={[PH.x + PH.w / 2, PH.y + PH.d / 2]} b={[DEV.x + DEV.w / 2, DEV.y + DEV.d / 2]} from={PH} to={DEV} hot={termUp && !signedIn} />
      {(link || code) && <Shadow at={(link ?? code)!} r={0.8} />}
      <Tower {...DEV} busy={termUp && !signedIn} />
      <Phone {...PH} busy={step === 1 || step === 2} />
      <G opacity={fade}>
        {term && <Cube at={term} size={1.5} tint="ink" state={signedIn ? "idle" : "work"} />}
        {link && <Cube at={link} size={1.1} tint={LINK} />}
        {linkHere && <Cube at={OVER_PH} size={1.1} tint={LINK} state="work" />}
        {code && <Cube at={code} size={1.1} tint={CODE} />}
        {key && <Cube at={key} size={1.5} tint={OK} state={signedIn ? "done" : "idle"} opacity={seg(t, B.key, B.key + 0.3)} />}
        {signedIn && (
          <G opacity={0.9}>
            <Cube at={OVER_PH} size={1.1} tint={LINK} state="ghost" />
            <G transform={onTop(OVER_PH[0] - 0.55, OVER_PH[1] - 0.55, OVER_PH[2] + 1.1)}>
              <Line x1={4} y1={4} x2={10.5} y2={10.5} stroke={c.mut} strokeWidth={1.3} strokeLinecap="round" />
              <Line x1={10.5} y1={4} x2={4} y2={10.5} stroke={c.mut} strokeWidth={1.3} strokeLinecap="round" />
            </G>
          </G>
        )}
      </G>
      <Callout at={[ON_DEV[0] - 1.2, ON_DEV[1] + 1.95, ON_DEV[2] + 1.5]} dx={-30} dy={-26} show={t >= B.termIn && t < B.link}>not recorded</Callout>
      <Callout at={[OVER_PH[0] + 0.55, OVER_PH[1] - 0.55, OVER_PH[2] + 1.1]} dx={26} dy={-20} show={linkHere}>link, opened here</Callout>
      <Callout at={[ON_DEV[0], ON_DEV[1] + 0.55, ON_DEV[2] + 0.6]} dx={-34} dy={-30} show={t >= B.codeIn && t < B.key + 0.2}>code, used once</Callout>
      <Callout at={[ON_DEV[0] + 0.4, ON_DEV[1] - 0.4, ON_DEV[2] + 1.6]} dx={-30} dy={-30} show={signedIn && t < B.fade}>login saved here</Callout>
      <G>
        <SvgText x={lx} y={ly + 24} textAnchor="middle" fontSize={12} fill={c.hi} fontWeight="500">this phone</SvgText>
        <SvgText x={lx} y={ly + 40} textAnchor="middle" fontFamily={MONO} fontSize={10.5} fill={c.mut}>{step === 1 ? "approve" : step === 2 ? "copy the code" : signedIn ? "nothing kept" : "browser"}</SvgText>
        <SvgText x={dx} y={dy + 24} textAnchor="middle" fontSize={12} fill={c.hi} fontWeight="500">{device}</SvgText>
        <SvgText x={dx} y={dy + 40} textAnchor="middle" fontFamily={MONO} fontSize={10.5} fill={signedIn ? OK : c.mut}>{signedIn ? "signed in" : termUp ? "signing in" : "not signed in"}</SvgText>
      </G>
    </G>
  );
}

export function SignInScene({ device }: { device: string }) {
  const t = useClock(LOOP, 10.8);
  const th = useTheme();
  const step = stepAt(t);
  return (
    <View style={{ gap: 10 }}>
      <IsoFrame view={VIEW} t={t} label={`Signing Claude Code in on ${device}`}>
        <Scene t={t} device={device} />
      </IsoFrame>
      {SIGN_IN_STEPS(device).map((s, i) => (
        <View key={s.title} style={{ flexDirection: "row", gap: 10, opacity: i === step ? 1 : 0.5 }}>
          <Text style={{ color: th.faint, fontFamily: MONO, fontSize: 11, width: 18 }}>0{i + 1}</Text>
          <View style={{ flex: 1 }}>
            <Text style={{ color: th.text, fontSize: 13, fontWeight: "600" }}>{s.title}</Text>
            <Text style={{ color: th.muted, fontSize: 12, lineHeight: 17 }}>{s.text}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}
