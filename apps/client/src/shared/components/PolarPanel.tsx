import type { PropsWithChildren } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import Svg, { Circle, Path } from "react-native-svg";
import ChevronLeft from "lucide-react-native/icons/chevron-left";
import { AppText } from "./Primitives";
import { colors } from "../theme/tokens";

export function FinanceBack() {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Back to Finance"
      style={s.back} onPress={() => router.canGoBack() ? router.back() : router.replace("/finance")}>
      <ChevronLeft color={colors.accent} size={20} />
      <AppText style={{ color: colors.accent }}>Finance</AppText>
    </Pressable>
  );
}

export function PolarPanel({ children, waves }: PropsWithChildren<{ waves?: boolean }>) {
  return (
    <LinearGradient colors={["#103A55", "#081D34", "#071828"]} start={{x:1,y:0}} end={{x:0,y:1}} style={s.panel}>
      {waves && <View aria-hidden pointerEvents="none" style={s.lines}>
        <Svg width="100%" height="100%" viewBox="0 0 320 160" preserveAspectRatio="none">
          {Array.from({ length: 24 }, (_, i) => (
            <Path key={i} d={`M30 170 C180 ${100-i*4} 240 ${174-i*4} 338 ${-12+i*5}`}
              stroke="#53E5FC" strokeWidth={0.85} opacity={0.26-i*.009} fill="none" />
          ))}
        </Svg>
      </View>}
      {children}
    </LinearGradient>
  );
}

export function VaultHeader({ open }: { open: boolean }) {
  return (
    <PolarPanel>
      <View style={s.vault}>
        <View style={{flex: 1, gap: 8, minWidth: 140}}>
          <AppText accessibilityRole="header" style={s.title}>Digital Vault</AppText>
          <AppText style={{color: "#C2DBEB"}}>Encrypted on this device before storage. Your passphrase and recovery key are never uploaded.</AppText>
        </View>
        <View aria-hidden style={s.seal}>
          <Svg width={92} height={92} style={StyleSheet.absoluteFill}>
            <Circle cx={46} cy={46} r={44} stroke="#4484A0" fill="#092037" />
            <Circle cx={46} cy={46} r={38} stroke="#71E4FF" strokeWidth={5} strokeDasharray="1 3" fill="none" />
            <Circle cx={46} cy={46} r={30} stroke="#2F607B" fill="#102F49" />
            <Path d={open ? "M39 43 V38 A7 7 0 0 1 53 38" : "M39 43 V38 A7 7 0 0 1 53 38 V43"}
              fill="none" strokeWidth={2.5} strokeLinecap="round" stroke="#B6F5FF" />
            <Path d="M37 43 H55 Q58 43 58 46 V56 Q58 59 55 59 H37 Q34 59 34 56 V46 Q34 43 37 43"
              fill="#B6F5FF" />
            <Circle cx={46} cy={51} r={2.5} fill="#102F49" />
          </Svg>
        </View>
      </View>
    </PolarPanel>
  );
}

const s = StyleSheet.create({
  back: { flexDirection: "row", alignItems: "center", minHeight: 48, alignSelf: "flex-start", gap: 4 },
  panel: { padding: 18, borderRadius: 23, borderWidth: 1, borderColor: "#2D6581", overflow: "hidden", gap: 10 },
  lines: { position: "absolute", width: "100%", height: "100%", right: 0, bottom: 0 },
  vault: { flexDirection: "row", gap: 12, flexWrap: "wrap", alignItems: "center" },
  title: { fontSize: 26, lineHeight: 33, fontWeight: "700" },
  seal: { height: 92, width: 92, alignItems: "center", justifyContent: "center" },
});
