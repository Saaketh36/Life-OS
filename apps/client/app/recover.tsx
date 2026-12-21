import { useRef, useState } from "react";
import { Platform, ScrollView, StyleSheet, TextInput } from "react-native";
import { Link } from "expo-router";
import { AppText, Card, ActionButton } from "@/shared/components/Primitives";
import { colors } from "@/shared/theme/tokens";
import { supabase } from "@/infrastructure/supabase/client";
import { recoveryRequestErrorMessage } from "@/features/auth/recoveryRequestError";

export default function Recover() {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  async function send() {
    if (sending.current) return;
    setMessage("");
    if (!supabase) { setMessage("Recovery is unavailable until Supabase is configured."); return; }
    const accountEmail = email.trim();
    if (!accountEmail || !accountEmail.includes("@")) { setMessage("Enter your account email address first."); return; }
    sending.current = true;
    setBusy(true);
    try {
      const redirectTo = Platform.OS === "web" ? `${window.location.origin}/reset-password` : "lifeos://reset-password";
      const { error } = await supabase.auth.resetPasswordForEmail(accountEmail, { redirectTo });
      setMessage(error ? recoveryRequestErrorMessage(error) : "If the address is eligible, a recovery link will be sent.");
    } catch (error) { setMessage(recoveryRequestErrorMessage(error)); }
    finally { sending.current = false; setBusy(false); }
  }
  return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.wrap}>
    <Link href="/login" style={s.link}>← Back to sign in</Link>
    <AppText accessibilityRole="header" style={s.title}>Reset password</AppText>
    <AppText style={s.muted}>Enter your account email to request a recovery link.</AppText>
    <Card><TextInput value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" autoCorrect={false} accessibilityLabel="Account email" placeholder="you@example.com" placeholderTextColor={colors.secondaryText} style={s.input}/>
      <ActionButton disabled={busy} label={busy ? "Sending…" : "Send recovery link"} onPress={send}/>
      {!!message && <AppText accessibilityRole="alert">{message}</AppText>}
    </Card>
  </ScrollView>;
}
const s = StyleSheet.create({wrap:{flexGrow:1,justifyContent:"center",padding:20,gap:16,maxWidth:500,width:"100%",alignSelf:"center"},title:{fontSize:29,fontWeight:"700"},muted:{color:colors.secondaryText},link:{color:colors.softViolet,minHeight:48,lineHeight:24,paddingVertical:12},input:{minHeight:52,fontSize:16,paddingVertical:10,borderColor:colors.border,borderWidth:1,borderRadius:12,color:colors.text,paddingHorizontal:12,marginBottom:12}});
