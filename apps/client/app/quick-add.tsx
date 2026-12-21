import { useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { ActionButton, AppText, Card } from "@/shared/components/Primitives";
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
          <ScrollView>
            {[
              ["−", "Add expense"],
              ["＋", "Add income"],
              ["⇄", "Transfer money"],
            ].map(([icon, label]) => (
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
                <Card style={s.icon}>
                  <AppText>{icon}</AppText>
                </Card>
                <AppText style={s.label}>{label}</AppText>
                <AppText style={s.arrow}>→</AppText>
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
    backgroundColor: colors.elevated,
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
  title: { fontSize: 20, fontWeight: "700" },
  item: { minHeight: 60, flexDirection: "row", alignItems: "center", gap: 12 },
  icon: { width: 48, alignItems: "center" },
  label: { flexShrink: 1 },
  arrow: { marginLeft: "auto", color: colors.secondaryText },
});
