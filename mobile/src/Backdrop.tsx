// Behind every page: the cristae, kept light so the page's content is what's
// read. Fills its parent and takes no touches.
import { memo, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { cristae } from "./cristae";
import { useDark, useTheme } from "./theme";

const CELL = 4;

export const Backdrop = memo(function Backdrop({ faint = false }: { faint?: boolean }) {
  const t = useTheme();
  const dark = useDark();
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const grid = useMemo(() => (size ? cristae(size.w / CELL, size.h / CELL) : null), [size]);
  // The desktop's alphas (out of 255), a little lighter on a small screen, lighter still when faint.
  const k = faint ? 0.45 : 0.7;
  const strong = ((dark ? 54 : 44) / 255) * k;
  const soft = ((dark ? 20 : 18) / 255) * k;
  return (
    <View
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        if (!size || Math.abs(size.w - width) > 1 || Math.abs(size.h - height) > 1) setSize({ w: width, h: height });
      }}
    >
      {size && grid ? (
        <Svg width={size.w} height={size.h} viewBox={`0 0 ${Math.floor(size.w / CELL)} ${Math.floor(size.h / CELL)}`} preserveAspectRatio="none">
          <Path d={grid.soft} fill={`rgba(${t.dots},${soft.toFixed(3)})`} />
          <Path d={grid.strong} fill={`rgba(${t.dots},${strong.toFixed(3)})`} />
        </Svg>
      ) : null}
    </View>
  );
});
