// The pixel characters (Mitochondria's cast: the mitochondrion itself, a
// cell, ATP, the membrane, cytoplasm, the nucleus and a ribosome), drawn as
// crisp squares, the same as on the desktop and the website. They bob gently
// and blink now and then, unless the phone asks for less motion.
import { useEffect, useMemo, useState } from "react";
import { AccessibilityInfo, Animated, Easing, type ViewStyle } from "react-native";
import Svg, { G, Rect } from "react-native-svg";
import { SPRITES } from "./sprites";

export type PixelName = keyof typeof SPRITES;

/** The phone's "reduce motion" setting, live. */
export function useReducedMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let on = true;
    AccessibilityInfo.isReduceMotionEnabled().then((v) => { if (on) setReduce(v); }).catch(() => {});
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduce);
    return () => { on = false; sub.remove(); };
  }, []);
  return reduce;
}

type Run = { x: number; y: number; n: number; fill: string; eye: boolean };

/** One rectangle per run of the same colour; eyes apart so they can blink. */
export function runs(name: PixelName): Run[] {
  const s = SPRITES[name];
  const pal = s.pal as Record<string, string>;
  const out: Run[] = [];
  s.rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const ch = row[x];
      let n = 1;
      while (x + n < row.length && row[x + n] === ch) n++;
      if (ch !== "." && pal[ch]) out.push({ x, y, n, fill: pal[ch], eye: ch === "e" || ch === "w" });
      x += n;
    }
  });
  return out;
}

/** The width a character takes at a height. */
export const pixelWidth = (name: PixelName, height: number) => (height * SPRITES[name].w) / SPRITES[name].h;

export function Pixel({ name, height = 48, still = false, style }: { name: PixelName; height?: number; still?: boolean; style?: ViewStyle }) {
  const s = SPRITES[name];
  const reduce = useReducedMotion();
  const quiet = still || reduce;
  const parts = useMemo(() => runs(name), [name]);
  const [bob] = useState(() => new Animated.Value(0));
  const [blink, setBlink] = useState(false);

  useEffect(() => {
    if (quiet) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(bob, { toValue: 1, duration: 1400, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(bob, { toValue: 0, duration: 1400, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [quiet, bob]);

  useEffect(() => {
    if (quiet) return;
    let shut: ReturnType<typeof setTimeout> | undefined;
    const every = setInterval(() => {
      setBlink(true);
      shut = setTimeout(() => setBlink(false), 140);
    }, 3200 + Math.round(Math.random() * 2400));
    return () => { clearInterval(every); clearTimeout(shut); };
  }, [quiet]);

  const unit = height / s.h;
  return (
    <Animated.View style={[{ width: pixelWidth(name, height), height }, { transform: [{ translateY: bob.interpolate({ inputRange: [0, 1], outputRange: [0, -Math.max(1, unit)] }) }] }, style]}>
      <Svg width="100%" height="100%" viewBox={`0 0 ${s.w} ${s.h}`}>
        <G>{parts.filter((p) => !p.eye).map((p) => <Rect key={`${p.x}-${p.y}`} x={p.x} y={p.y} width={p.n + 0.04} height={1.04} fill={p.fill} />)}</G>
        {!blink && <G>{parts.filter((p) => p.eye).map((p) => <Rect key={`${p.x}-${p.y}`} x={p.x} y={p.y} width={p.n + 0.04} height={1.04} fill={p.fill} />)}</G>}
      </Svg>
    </Animated.View>
  );
}
