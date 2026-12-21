import { type PropsWithChildren, useId } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Svg, { Defs, LinearGradient as Fade, Path, Stop } from "react-native-svg";
import Bell from "lucide-react-native/icons/bell";
import Lock from "lucide-react-native/icons/lock";
import Coins from "lucide-react-native/icons/coins";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import { router } from "expo-router";
import { AppText } from "@/shared/components/Primitives";
import { colors } from "@/shared/theme/tokens";

// Decorative light only. The forecast is presented as text, never encoded in the wave.
function Aurora() {
  const id = "polar" + useId().replace(/[^a-z0-9]/gi, "");
  return (
    <View pointerEvents="none" aria-hidden style={{ height: 76 }}>
      <Svg width="100%" height="100%" viewBox="0 0 360 76" preserveAspectRatio="none">
        <Defs>
          <Fade id={id} x1="0%" y1="0%" x2="0%" y2="100%">
            <Stop offset="0" stopColor="#087CCA" stopOpacity={0} />
            <Stop offset=".7" stopColor="#00DDFB" stopOpacity={.38} />
            <Stop offset=".94" stopColor="#62FFF2" stopOpacity={.9} />
            <Stop offset="1" stopColor="#058DFF" stopOpacity={0} />
          </Fade>
        </Defs>
        {Array.from({ length: 90 }, (_, i) => {
          const y = 56 + 7 * Math.cos(i / 7) - 32 * Math.exp(-(((i - 81) / 15) ** 2));
          const h = 19 + 9 * Math.sin(i / 6) + 7 * Math.sin(i * 9);
          return <Path key={i} d={`M${4*i-7} ${y-h} l11 -7 -2 ${h+9} -7 1 Z`}
            opacity={.35 + .13 * Math.sin(i * 5)} fill={`url(#${id})`} />;
        })}
        {[24, 14, 7, 3, 1].map((width, index) => (
          <Path key={width} d="M0 63 C42 63 57 43 105 51 S157 69 200 61 S261 35 301 29 S335 30 360 35"
            stroke={index < 2 ? "#00AFFF" : "#54FFEE"} strokeWidth={width}
            opacity={0.09 + index * 0.045} fill="none" />
        ))}
      </Svg>
    </View>
  );
}

type Props = PropsWithChildren<{ onReminders: () => void; count?: number }>;

export function PolarDeck({ children, onReminders, count }: Props) {
  return (
    <View>
      <LinearGradient colors={["#104461", "#092135"]} style={[s.layer, s.back]}>
        <Pressable accessibilityRole="button" onPress={() => router.push("/vault")} style={s.row}>
          <Lock color={colors.softViolet} size={21} />
          <AppText style={s.name}>Vault</AppText>
          <ChevronRight color={colors.text} size={19} />
        </Pressable>
      </LinearGradient>
      <LinearGradient colors={["#215276", "#0D2135"]} style={[s.layer, s.middle]}>
        <Pressable accessibilityRole="button" onPress={onReminders} style={s.row}>
          <Bell color={colors.text} size={21} />
          <AppText style={s.name}>Reminders</AppText>
          {count ? <AppText>{count} active</AppText> : <ChevronRight color={colors.text} size={19} />}
        </Pressable>
      </LinearGradient>
      <LinearGradient colors={["#0A223C", "#041325", "#06263F"]} style={[s.layer, s.front]}>
        <Pressable accessibilityRole="button" onPress={() => router.push("/finance")} style={s.row}>
          <Coins color={colors.softViolet} size={23} />
          <AppText style={[s.name, {color: colors.softViolet}]}>Finance</AppText>
          <ChevronRight color={colors.softViolet} size={19} />
        </Pressable>
        <View style={{paddingHorizontal: 18, gap: 4}}>{children}</View>
        <Aurora />
      </LinearGradient>
    </View>
  );
}

const s = StyleSheet.create({
  layer: { borderRadius: 22, borderWidth: 1, borderColor: "#37799B", overflow: "hidden" },
  back: { marginHorizontal: 18, paddingBottom: 22 },
  middle: { marginHorizontal: 9, marginTop: -22, paddingBottom: 22 },
  front: { marginTop: -22, borderColor: "#2091B7" },
  row: { minHeight: 56, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 18, paddingVertical: 10 },
  name: { flex: 1, fontWeight: "600", fontSize: 19, lineHeight: 26 },
});
