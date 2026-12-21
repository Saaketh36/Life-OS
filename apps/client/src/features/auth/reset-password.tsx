import { useEffect, useRef, useState } from "react";
import { Platform, ScrollView, StyleSheet, TextInput } from "react-native";
import { Link, router, useLocalSearchParams } from "expo-router";
import { AppText, Card, ActionButton } from "@/shared/components/Primitives";
import { colors } from "@/shared/theme/tokens";
import { supabase } from "@/infrastructure/supabase/client";
import { exchangeRecoveryCode, isRecoveryExchange, recoveryErrorMessage, removeRecoveryQuery } from "./recoveryFlow";

export default function ResetPassword() {
  const params = useLocalSearchParams<{ code?: string; sb_flow_id?: string; error?: string; error_code?: string }>();
  // The browser URL is available before Expo Router has finished hydrating route parameters.
  const query = Platform.OS === "web" && typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
  const code = typeof params.code === "string" ? params.code : query?.get("code") ?? undefined;
  const flowId = typeof params.sb_flow_id === "string" ? params.sb_flow_id : query?.get("sb_flow_id") ?? undefined;
  const callbackError = params.error_code ?? params.error ?? query?.get("error_code") ?? query?.get("error") ?? undefined;
  const [pwd, setPwd] = useState("");
  const [confirm, setConfirm] = useState("");
  const [message, setMessage] = useState("Checking your recovery link…");
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const submitting = useRef(false);

  useEffect(() => {
    if (!supabase) { setMessage("Password reset is unavailable until Supabase is configured."); return; }
    const auth = supabase.auth;
    let active = true;
    setReady(false);
    setMessage("Checking your recovery link…");
    const { data: listener } = auth.onAuthStateChange(event => {
      if (active && code && event === "PASSWORD_RECOVERY") {
        setReady(true);
        setMessage("Choose a new password.");
      }
    });
    const check = async () => {
      try {
        // getSession waits for initialization; an ordinary session does not authorize recovery.
        const { error: initializationError } = await auth.getSession();
        if (!active) return;
        if (initializationError && !code) { setMessage(recoveryErrorMessage(initializationError)); return; }
        if (callbackError) { setMessage(recoveryErrorMessage({ code: callbackError })); return; }
        if (!code) { setMessage("Open this screen from a new password recovery link."); return; }
        setBusy(true);
        const result = await exchangeRecoveryCode(auth, code, flowId);
        if (!active) return;
        if (result.error) { setReady(false); setMessage(recoveryErrorMessage(result.error)); return; }
        if (!isRecoveryExchange(result)) {
          setReady(false);
          setMessage("This link is not a password recovery link. Request a new recovery link.");
          return;
        }
        setReady(true);
        setMessage("Choose a new password.");
        if (Platform.OS === "web") window.history.replaceState(window.history.state, "", removeRecoveryQuery(new URL(window.location.href)));
      } catch (error) {
        if (active) { setReady(false); setMessage(recoveryErrorMessage(error)); }
      } finally { if (active) setBusy(false); }
    };
    void check();
    return () => { active = false; listener.subscription.unsubscribe(); };
  }, [code, flowId, callbackError]);

  async function update() {
    if (!supabase) { setMessage("Password reset is unavailable until Supabase is configured."); return; }
    if (!ready) { setMessage("Open a valid recovery link before changing your password."); return; }
    if (submitting.current) return;
    if (pwd.length < 12 || pwd !== confirm) { setMessage("Use at least 12 characters and make both passwords match."); return; }
    submitting.current = true;
    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: pwd });
      if (error) throw error;
      setReady(false);
      // A verified recovery code already established an authenticated session.
      setMessage("Password updated. Opening your dashboard.");
      setTimeout(() => router.replace("/home"), 800);
    } catch (error) { setMessage(recoveryErrorMessage(error)); }
    finally { submitting.current = false; setBusy(false); }
  }

  return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.wrap}>
    <Link href="/login" style={s.link}>← Sign in</Link>
    <AppText accessibilityRole="header" style={s.title}>Choose a new password</AppText>
    <Card><TextInput value={pwd} onChangeText={setPwd} secureTextEntry accessibilityLabel="New password" autoComplete="new-password" placeholder="At least 12 characters" placeholderTextColor={colors.secondaryText} style={s.input}/>
      <TextInput value={confirm} onChangeText={setConfirm} secureTextEntry accessibilityLabel="Confirm password" autoComplete="new-password" placeholder="Confirm password" placeholderTextColor={colors.secondaryText} style={s.input}/>
      <ActionButton disabled={busy || !ready} label={busy ? "Working…" : "Save password"} onPress={update}/>
      {!!message && <AppText accessibilityRole="alert">{message}</AppText>}
    </Card>
  </ScrollView>;
}

const s = StyleSheet.create({wrap:{flexGrow:1,justifyContent:"center",padding:20,gap:16,maxWidth:500,width:"100%",alignSelf:"center"},title:{fontSize:28,fontWeight:"700"},link:{color:colors.softViolet,minHeight:48,lineHeight:24,paddingVertical:12},input:{minHeight:52,fontSize:16,paddingVertical:10,borderColor:colors.border,borderWidth:1,borderRadius:12,color:colors.text,paddingHorizontal:12,marginBottom:12}});
