import ArrowUpRight from "lucide-react-native/icons/arrow-up-right";
import ArrowDownLeft from "lucide-react-native/icons/arrow-down-left";
import ArrowLeftRight from "lucide-react-native/icons/arrow-left-right";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import { useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { ActionButton, AppText } from "@/shared/components/Primitives";
import { colors } from "@/shared/theme/tokens";
import { AuthBoundary } from "@/features/auth/AuthBoundary";

export default function QuickAddRoute() {
  return <AuthBoundary><QuickAdd /></AuthBoundary>;
}

function QuickAdd() {
  const [visible, setVisible] = useState(true);
  function close() {
    setVisible(false);
    if (router.canGoBack()) router.back();
    else router.replace("/home");
  }
  return (
    <Modal transparent animationType="slide" visible={visible} onRequestClose={close}>
      <Pressable style={s.scrim} onPress={close}>
        <Pressable style={s.sheet} onPress={(e) => e.stopPropagation()}>
          <View style={s.handle} />
          <AppText accessibilityRole="header" style={s.title}>Quick Add</AppText>
          <ScrollView contentContainerStyle={{gap: 6}}>
            {[
              { Icon: ArrowUpRight, label: "Add expense", tint: "#FFAD96", bg: "#402832" },
              { Icon: ArrowDownLeft, label: "Add income", tint: colors.success, bg: "#0E3935" },
              { Icon: ArrowLeftRight, label: "Transfer money", tint: colors.accent, bg: "#0C3551" },
            ].map(({ Icon, label, tint, bg }) => (
              <Pressable
                key={label}
                accessibilityRole="button"
                accessibilityLabel={label}
                onPress={() =>
                  router.replace({
                    pathname: "/(main)/finance",
                    params: { action: label, request: String(Date.now()) },
                  })
                }
                style={s.item}
              >
                <View style={[s.icon, {backgroundColor: bg}]}><Icon color={tint} size={25} /></View>
                <AppText style={s.label}>{label}</AppText>
                <ChevronRight color={colors.secondaryText} size={18} />
              </Pressable>
            ))}
            <ActionButton secondary label="Cancel" onPress={close} />
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
const s = StyleSheet.create({
  scrim: { flex: 1, justifyContent: "flex-end", backgroundColor: "#0009" },
  sheet: {
    maxHeight: "95%",
    backgroundColor: colors.surface,
    width: "100%", maxWidth: 520, alignSelf: "center", borderColor: "#336282", borderWidth: 1,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    paddingBottom: 36,
    gap: 16,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 4,
    backgroundColor: colors.secondaryText,
    alignSelf: "center",
  },
  title: { fontSize: 26, lineHeight: 34, fontWeight: "700" },
  item: { minHeight: 76, flexDirection: "row", alignItems: "center", gap: 12 },
  icon: { width: 48, height: 48, borderRadius: 16, justifyContent: "center", alignItems: "center" },
  label: { flex: 1, fontWeight: "600", fontSize: 17 },
});
