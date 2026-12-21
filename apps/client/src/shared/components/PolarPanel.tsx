import type { PropsWithChildren } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import Svg, { Circle, Path } from "react-native-svg";
import ChevronLeft from "lucide-react-native/icons/chevron-left";
import { Aurora } from "./Aurora";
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

export function PolarPanel({ children, lights = false }: PropsWithChildren<{ lights?: boolean }>) {
  return (
    <LinearGradient colors={["#103A55", "#081D34", "#071828"]} start={{x:1,y:0}} end={{x:0,y:1}} style={s.panel}>
      {children}
      {lights && <View style={{ marginHorizontal: -18, marginBottom: -18 }}><Aurora height={62} /></View>}
    </LinearGradient>
  );
}

export function VaultHeader({ open, configured, loading }: {
  open: boolean;
  configured?: boolean;
  loading: boolean;
}) {
  const unknown = loading ? "Checking status" : "Status unavailable";
  const state = open ? "Unlocked" : configured === undefined ? unknown : configured ? "Locked" : "Setup required";
  return (
    <View>
      <View style={s.backplate} />
      <PolarPanel lights>
        <View style={s.vault}>
          <View style={{flex: 1, gap: 8, minWidth: 130}}>
            <AppText accessibilityRole="header" style={s.title}>Digital Vault</AppText>
            <View style={s.state}>
              <View style={[s.dot, { backgroundColor: open ? colors.success : colors.accent }]} />
              <AppText style={{color: colors.softViolet, flexShrink: 1}}>{state}</AppText>
            </View>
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
      <AppText style={s.note}>Encrypted on this device before storage. Your passphrase and recovery key are never uploaded.</AppText>
    </View>
  );
}

const s = StyleSheet.create({
  back: { flexDirection: "row", alignItems: "center", minHeight: 48, alignSelf: "flex-start", gap: 4 },
  panel: { padding: 18, borderRadius: 23, borderWidth: 1, borderColor: "#2D6581", overflow: "hidden", gap: 10 },
  backplate: {height:32, marginHorizontal:16, marginBottom:-21, backgroundColor:"#164660", borderRadius:20, borderWidth:1, borderColor:"#428BA3"},
  state: { flexDirection:"row", gap:8, alignItems:"center" },
  dot: { width:7, height:7, borderRadius:4 },
  note: { color: colors.secondaryText, fontSize:14, lineHeight:21, marginTop:14, marginHorizontal:4 },
  vault: { flexDirection: "row", gap: 12, flexWrap: "wrap", alignItems: "center" },
  title: { fontSize: 26, lineHeight: 33, fontWeight: "700" },
  seal: { height: 92, width: 92, alignItems: "center", justifyContent: "center" },
});
