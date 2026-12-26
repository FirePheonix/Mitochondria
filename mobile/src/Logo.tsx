// Mitochondria's mark, alive: its four slabs fly in and lock together,
// breathe while nothing's happening, pass a spark around while work runs, and
// give one beat when it's done. Everything moves on the UI thread.
import { memo, useEffect, useMemo, useState } from "react";
import { Animated, Easing, StyleSheet, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { SLABS } from "./logoPaths";
import { useReducedMotion } from "./Pixel";
import { useTheme } from "./theme";

export type LogoMode = "idle" | "work" | "done";

/** Which way each slab leaves the middle, and its turn as the spark goes round clockwise. */
const WAY: { x: number; y: number; turn: number }[] = [
  { x: 0.58, y: -0.81, turn: 0 },
  { x: -0.93, y: -0.37, turn: 3 },
  { x: 0.88, y: 0.47, turn: 1 },
  { x: -0.52, y: 0.85, turn: 2 },
];

// How bright a slab is as the spark passes: a bump around its turn, sampled so the loop joins up.
const STOPS = Array.from({ length: 25 }, (_, i) => i / 24);
const bump = (turn: number) =>
  STOPS.map((p) => {
    const d = Math.abs(p - turn / 4);
    const near = Math.max(0, 1 - Math.min(d, 1 - d) * 3.2);
    return near * near * (3 - 2 * near);
  });

const Slab = memo(function Slab({ d, color, size }: { d: string; color: string; size: number }) {
  return <Svg width={size} height={size} viewBox="0 0 100 100"><Path d={d} fill={color} /></Svg>;
});

export function Logo({ size, mode = "idle" }: { size: number; mode?: LogoMode }) {
  const t = useTheme();
  const reduce = useReducedMotion();
  const [v] = useState(() => ({
    in: SLABS.map(() => new Animated.Value(0)),
    breath: new Animated.Value(0),
    spark: new Animated.Value(0),
    glow: new Animated.Value(0),
    beat: new Animated.Value(0),
  }));

  useEffect(() => {
    if (reduce) { v.in.forEach((a) => a.setValue(1)); return; }
    const a = Animated.stagger(110, [0, 2, 3, 1].map((i) => Animated.spring(v.in[i], { toValue: 1, stiffness: 95, damping: 13, mass: 1, useNativeDriver: true })));
    a.start();
    return () => a.stop();
  }, [reduce, v]);

  useEffect(() => {
    if (reduce) return;
    const half = (toValue: number) => Animated.timing(v.breath, { toValue, duration: 2100, easing: Easing.inOut(Easing.sin), useNativeDriver: true });
    const a = Animated.loop(Animated.sequence([half(1), half(0)]));
    a.start();
    return () => a.stop();
  }, [reduce, v]);

  const working = mode === "work";
  useEffect(() => {
    const fade = Animated.timing(v.glow, { toValue: working ? 1 : 0, duration: 450, useNativeDriver: true });
    fade.start();
    if (!working || reduce) return () => fade.stop();
    v.spark.setValue(0);
    const a = Animated.loop(Animated.timing(v.spark, { toValue: 1, duration: 2200, easing: Easing.linear, useNativeDriver: true }));
    a.start();
    // The loop is left to run while the glow fades; the next start replaces it.
    return () => { fade.stop(); a.stop(); };
  }, [working, reduce, v]);

  const done = mode === "done";
  useEffect(() => {
    if (!done || reduce) return;
    v.beat.setValue(0);
    const a = Animated.timing(v.beat, { toValue: 1, duration: 1100, delay: 350, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    a.start();
    return () => a.stop();
  }, [done, reduce, v]);

  const slabs = useMemo(
    () => WAY.map((w, i) => {
      const lit = Animated.multiply(v.glow, v.spark.interpolate({ inputRange: STOPS, outputRange: bump(w.turn) }));
      const along = (k: number) =>
        Animated.add(
          v.in[i].interpolate({ inputRange: [0, 1], outputRange: [k * size * 0.95, 0] }),
          Animated.add(
            v.breath.interpolate({ inputRange: [0, 1], outputRange: [0, k * size * 0.022] }),
            Animated.add(
              lit.interpolate({ inputRange: [0, 1], outputRange: [0, k * size * 0.05] }),
              v.beat.interpolate({ inputRange: [0, 0.18, 0.45, 1], outputRange: [0, -k * size * 0.035, k * size * 0.08, 0] }),
            ),
          ),
        );
      return {
        lit,
        style: {
          opacity: v.in[i].interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 1, 1], extrapolate: "clamp" as const }),
          transform: [
            { translateX: along(w.x) },
            { translateY: along(w.y) },
            { scale: v.in[i].interpolate({ inputRange: [0, 1], outputRange: [0.55, 1] }) },
          ],
        },
      };
    }),
    [size, v],
  );

  return (
    <View style={{ width: size, height: size }} accessibilityRole="image" accessibilityLabel="Mitochondria">
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, {
          borderRadius: size, borderWidth: 1.5, borderColor: t.ember,
          opacity: v.beat.interpolate({ inputRange: [0, 0.2, 0.35, 1], outputRange: [0, 0, 0.7, 0] }),
          transform: [{ scale: v.beat.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0.8, 0.8, 1.9] }) }],
        }]}
      />
      {SLABS.map((d, i) => (
        <Animated.View key={i} style={[StyleSheet.absoluteFill, slabs[i].style]}>
          <Slab d={d} color={t.text} size={size} />
          <Animated.View style={[StyleSheet.absoluteFill, { opacity: slabs[i].lit }]}>
            <Slab d={d} color={t.ember} size={size} />
          </Animated.View>
        </Animated.View>
      ))}
    </View>
  );
}
