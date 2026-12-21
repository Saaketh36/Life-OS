import { type PropsWithChildren } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Aurora } from "@/shared/components/Aurora";
import Bell from "lucide-react-native/icons/bell";
import Lock from "lucide-react-native/icons/lock";
import Coins from "lucide-react-native/icons/coins";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import { router } from "expo-router";
import { AppText } from "@/shared/components/Primitives";
import { colors } from "@/shared/theme/tokens";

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
