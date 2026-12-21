import { offlineFinance } from "@/features/finance/offline/service";
import { useRef, useState } from "react";
import { ScrollView, StyleSheet, TextInput, View } from "react-native";
import { Link, router } from "expo-router";
import { AppText, ActionButton, Card } from "@/shared/components/Primitives";
import { colors } from "@/shared/theme/tokens";
import { supabase } from "@/infrastructure/supabase/client";
import { getPublicEnv } from "@/config/env";
import { checkAuthHealth, authHealthMessages } from "@/features/auth/authHealth";
import { authErrorMessage, isConnectionFailure } from "@/features/auth/authErrorMessage";

export default function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submitting = useRef(false);
  const passwordField = useRef<React.ComponentRef<typeof TextInput>>(null);
  const [canCheck, setCanCheck] = useState(false);
  const [checking, setChecking] = useState(false);
  const [notice, setNotice] = useState("");
  function failure(cause: unknown) {
    setError(authErrorMessage(cause));
    setCanCheck(isConnectionFailure(cause));
  }
  async function checkConnection() {
    if (submitting.current) return;
    submitting.current = true;
    setChecking(true);
    setError("");
    setNotice("");
    try {
      const status = await checkAuthHealth(getPublicEnv());
      if (status === "available") {
        setCanCheck(false);
        setNotice(authHealthMessages[status]);
      } else setError(authHealthMessages[status]);
    } finally {
      setChecking(false);
      submitting.current = false;
    }
  }

  async function signIn() {
    if (submitting.current) return;
    setError("");
    setNotice("");
    setCanCheck(false);
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || !password) {
      setError("Enter both your email and password.");
      return;
    }
    if (!supabase) {
      setError("Sign-in is unavailable because the Supabase app configuration is missing.");
      return;
    }
    submitting.current = true;
    setBusy(true);
    try {
      const { data, error: authError } = await supabase.auth.signInWithPassword({
        email: normalizedEmail,
        password,
      });
      if (authError) {
        failure(authError);
        return;
      }
      if (data.user) void offlineFinance?.resumeAfterSignIn(data.user.id).catch(() => undefined);
      router.replace("/home");
    } catch (authError) {
      failure(authError);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.wrap}>
      <View style={s.form}>
        <AppText style={s.brand}>LifeOS</AppText>
        <AppText accessibilityRole="header" style={s.title}>
          Welcome back
        </AppText>
        <AppText style={s.muted}>Sign in to your private workspace.</AppText>
        <Card>
          <AppText>Email</AppText>
          <TextInput
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            keyboardType="email-address"
            textContentType="emailAddress"
            editable={!busy}
            onSubmitEditing={() => passwordField.current?.focus()}
            returnKeyType="next"
            accessibilityLabel="Email"
            placeholder="you@example.com"
            placeholderTextColor={colors.secondaryText}
            style={s.input}
          />
          <AppText>Password</AppText>
          <TextInput
            ref={passwordField}
            editable={!busy}
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="current-password"
            textContentType="password"
            returnKeyType="go"
            onSubmitEditing={() => void signIn()}
            accessibilityLabel="Password"
            placeholder="Password"
            placeholderTextColor={colors.secondaryText}
            style={s.input}
          />
          {!!error && (
            <AppText accessibilityRole="alert" style={s.error}>
              {error}
            </AppText>
          )}
          {!!notice && (
            <AppText accessibilityLiveRegion="polite" style={s.notice}>
              {notice}
            </AppText>
          )}
          {canCheck && (
            <ActionButton
              secondary
              disabled={checking}
              label={checking ? "Checking connection…" : "Check connection"}
              onPress={() => void checkConnection()}
            />
          )}
          <ActionButton
            disabled={busy || checking}
            label={busy ? "Signing in…" : "Sign in"}
            onPress={() => void signIn()}
          />
          <Link href="/recover" style={s.link}>
            Forgot password?
          </Link>
        </Card>
        <AppText style={s.muted}>Access is by invitation only.</AppText>
      </View>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  wrap: { flexGrow: 1, justifyContent: "center", padding: 20 },
  form: { width: "100%", maxWidth: 460, alignSelf: "center", gap: 16 },
  brand: { color: colors.softViolet, fontSize: 17, fontWeight: "700" },
  notice: { color: colors.success },
  title: { fontSize: 30, lineHeight: 38, fontWeight: "700" },
  muted: { color: colors.secondaryText },
  input: {
    minHeight: 52,
    fontSize: 16,
    paddingVertical: 10,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 12,
    color: colors.text,
    paddingHorizontal: 12,
    marginTop: 6,
    marginBottom: 12,
  },
  error: { color: colors.error },
  link: { color: colors.softViolet, minHeight: 48, lineHeight: 24, padding: 12, textAlign: "center" },
});
