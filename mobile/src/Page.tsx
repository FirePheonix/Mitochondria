// A tab's page: the theme's background with the cristae behind the content.
import type { ReactNode } from "react";
import { View } from "react-native";
import { Backdrop } from "./Backdrop";
import { useTheme } from "./theme";

export function Page({ children }: { children: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <Backdrop />
      {children}
    </View>
  );
}
