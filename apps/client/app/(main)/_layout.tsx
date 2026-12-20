import { FinanceSync } from "@/features/finance/offline/FinanceSync";
import { Tabs, router } from "expo-router";
import FolderLock from "lucide-react-native/icons/folder-lock";
import Home from "lucide-react-native/icons/home";
import Plus from "lucide-react-native/icons/plus";
import WalletCards from "lucide-react-native/icons/wallet-cards";
import { Platform, Pressable, StyleSheet, useWindowDimensions } from "react-native";
import { AuthBoundary } from "@/features/auth/AuthBoundary";
import { colors } from "@/shared/theme/tokens";

export default function MainLayout() {
  const { fontScale } = useWindowDimensions();

  return (
    <AuthBoundary>
      <FinanceSync />
      <Tabs
        safeAreaInsets={{ bottom: 0 }}
        screenOptions={{
          headerShown: false,
          tabBarHideOnKeyboard: Platform.OS === "android",
          tabBarActiveTintColor: colors.accent,
          tabBarInactiveTintColor: colors.secondaryText,
          tabBarLabelPosition: "below-icon",
          tabBarStyle: [styles.bar, { height: 52 + Math.ceil(18 * fontScale) }],
          tabBarLabelStyle: styles.label,
          sceneStyle: { backgroundColor: colors.background },
        }}
      >
        <Tabs.Screen
          name="home"
          options={{
            title: "Home",
            tabBarIcon: ({ color }) => <Home color={color} size={22} />,
          }}
        />
        <Tabs.Screen
          name="finance"
          options={{
            title: "Finance",
            tabBarIcon: ({ color }) => <WalletCards color={color} size={22} />,
          }}
        />
        <Tabs.Screen
          name="add"
          options={{
            title: "Quick add",
            tabBarButton: () => (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Quick add transaction"
                onPress={() => router.push("/quick-add")}
                style={({ pressed }) => [styles.add, pressed && styles.pressed]}
              >
                <Plus size={26} color={colors.background} />
              </Pressable>
            ),
          }}
        />
        <Tabs.Screen name="automation" options={{ href: null }} />
        <Tabs.Screen
          name="vault"
          options={{
            title: "Vault",
            tabBarIcon: ({ color }) => <FolderLock color={color} size={22} />,
          }}
        />
      </Tabs>
    </AuthBoundary>
  );
}

const styles = StyleSheet.create({
  bar: {
    backgroundColor: colors.secondary,
    borderTopColor: colors.border,
    paddingVertical: 5,
  },
  label: { fontSize: 12, lineHeight: 16, fontWeight: "600" },
  add: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "center",
    marginVertical: "auto",
  },
  pressed: { opacity: 0.75 },
});
