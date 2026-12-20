import { Stack, type ErrorBoundaryProps } from "expo-router";
import { useEffect } from "react";
import { StatusBar } from "expo-status-bar";
import {
  AppState,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { colors } from "@/shared/theme/tokens";
import { syncAuthRefreshLifecycle } from "@/features/auth/authRefreshLifecycle";
import { supabase } from "@/infrastructure/supabase/client";

export default function RootLayout() {
  useEffect(() => {
    if (!supabase || Platform.OS === "web") return;
    const auth = supabase.auth;
    const listener = AppState.addEventListener("change", (state) => {
      void syncAuthRefreshLifecycle(auth, state === "active");
    });
    return () => listener.remove();
  }, []);
  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <KeyboardAvoidingView
        enabled={Platform.OS === "android"}
        behavior={Platform.OS === "android" ? "padding" : undefined}
        style={{ flex: 1, backgroundColor: colors.background }}
      >
        <SafeAreaView edges={["top", "bottom"]} style={{ flex: 1 }}>
          <Stack
            screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}
          >
            <Stack.Screen
              name="quick-add"
              options={{ presentation: "transparentModal", animation: "slide_from_bottom" }}
            />
          </Stack>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </SafeAreaProvider>
  );
}

/** Route-wide fallback for render failures; never log exception messages or component state. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const errorName = ["Error", "TypeError", "RangeError", "ReferenceError", "SyntaxError"].includes(
    error.name,
  )
    ? error.name
    : "UnknownError";
  console.error("[LifeOS] route_render_error", { name: errorName });

  return (
    <View style={s.errorPage}>
      <Text accessibilityRole="header" style={s.title}>
        LifeOS couldn’t open this screen
      </Text>
      <Text style={s.body}>Your saved records have not been changed. Retry to reload the screen.</Text>
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          void retry().catch(() => console.error("[LifeOS] route_retry_failed"));
        }}
        style={s.button}
      >
        <Text style={s.buttonText}>Retry</Text>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  errorPage: {
    flex: 1,
    justifyContent: "center",
    alignItems: "stretch",
    gap: 16,
    padding: 24,
    backgroundColor: colors.background,
  },
  title: { color: colors.text, fontSize: 22, fontWeight: "700" },
  body: { color: colors.secondaryText, fontSize: 15, lineHeight: 22 },
  button: {
    minHeight: 48,
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 24,
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonText: { color: "#111111", fontWeight: "700" },
});
