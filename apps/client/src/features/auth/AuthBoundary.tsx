import { createContext, useContext, useEffect, useState, type PropsWithChildren } from "react";
import { ActivityIndicator, View } from "react-native";
import { Redirect } from "expo-router";
import { supabase } from "@/infrastructure/supabase/client";
import { ActionButton, AppText } from "@/shared/components/Primitives";
import { colors } from "@/shared/theme/tokens";

const AuthOwner = createContext<string | null>(null);
export const useAuthOwner = () => useContext(AuthOwner);

export function AuthBoundary({ children }: PropsWithChildren) {
  const [owner, setOwner] = useState<string | null>(null);
  const [loading, setLoading] = useState(!!supabase);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!supabase) return;
    const client = supabase;
    let alive = true;
    let authEventReceived = false;
    setLoading(true);
    setFailed(false);
    const { data: subscription } = client.auth.onAuthStateChange((_event, session) => {
      authEventReceived = true;
      if (alive) { setFailed(false); setOwner(session?.user.id ?? null); setLoading(false); }
    });
    const sessionTimeout = setTimeout(() => {
      if (alive && !authEventReceived) { setFailed(true); setLoading(false); }
    }, 25000);
    void client.auth.getSession().then(({ data, error }) => {
      if (!alive || authEventReceived) return;
      if (error) setFailed(true);
      else { setFailed(false); setOwner(data.session?.user.id ?? null); }
      setLoading(false);
    }).catch(() => {
      if (alive && !authEventReceived) { setFailed(true); setLoading(false); }
    }).finally(() => clearTimeout(sessionTimeout));
    return () => { alive = false; clearTimeout(sessionTimeout); subscription.subscription.unsubscribe(); };
  }, [attempt]);

  if (loading) return <View style={{ flex: 1, justifyContent: "center" }}><ActivityIndicator color={colors.accent} accessibilityLabel="Restoring session" /></View>;
  if (failed) return <View style={{ padding: 24, gap: 16 }}><AppText>Could not restore your session.</AppText><ActionButton label="Retry" onPress={() => setAttempt(x => x + 1)} /></View>;
  if (supabase && !owner) return <Redirect href="/login" />;
  // Changing owner unmounts all feature state, preventing stale data across accounts.
  return <AuthOwner.Provider key={owner ?? "unconfigured"} value={owner}>{children}</AuthOwner.Provider>;
}
