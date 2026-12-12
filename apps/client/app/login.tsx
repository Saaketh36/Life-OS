import { useRef, useState } from "react";
import { ScrollView, StyleSheet, TextInput, View } from "react-native";
import { Link, router } from "expo-router";
import { AppText, ActionButton, Card } from "@/shared/components/Primitives";
import { colors } from "@/shared/theme/tokens";
import { supabase } from "@/infrastructure/supabase/client";
import { authErrorMessage } from "@/features/auth/authErrorMessage";

export default function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submitting = useRef(false);

  async function signIn() {
    if (submitting.current) return;
    setError("");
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
      const { error: authError } = await supabase.auth.signInWithPassword({ email: normalizedEmail, password });
      if (authError) {
        setError(authErrorMessage(authError));
        return;
      }
      router.replace("/home");
    } catch (authError) {
      setError(authErrorMessage(authError));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.wrap}>
    <View style={s.form}>
      <Link href="/home" style={s.back}>← LifeOS</Link>
      <AppText style={s.title}>Welcome back</AppText>
      <AppText style={s.muted}>Sign in to your private workspace.</AppText>
      <Card>
        <AppText>Email</AppText>
        <TextInput value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false}
          autoComplete="email" keyboardType="email-address" textContentType="emailAddress"
          returnKeyType="next" accessibilityLabel="Email" placeholder="you@example.com"
          placeholderTextColor={colors.secondaryText} style={s.input}/>
        <AppText>Password</AppText>
        <TextInput value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none"
          autoCorrect={false} autoComplete="current-password" textContentType="password"
          returnKeyType="go" onSubmitEditing={() => void signIn()} accessibilityLabel="Password"
          placeholder="Password" placeholderTextColor={colors.secondaryText} style={s.input}/>
        {!!error && <AppText accessibilityRole="alert" style={s.error}>{error}</AppText>}
        <ActionButton disabled={busy} label={busy ? "Signing in…" : "Sign in"} onPress={() => void signIn()}/>
        <Link href="/recover" style={s.link}>Forgot password?</Link>
      </Card>
      <AppText style={s.muted}>Accounts are invite-only. Public registration is disabled.</AppText>
    </View>
  </ScrollView>;
}

const s = StyleSheet.create({wrap:{flexGrow:1,justifyContent:"center",padding:20},form:{width:"100%",maxWidth:460,alignSelf:"center",gap:16},back:{color:colors.softViolet,paddingVertical:12},title:{fontSize:30,fontWeight:"700"},muted:{color:colors.secondaryText},input:{height:50,borderColor:colors.border,borderWidth:1,borderRadius:12,color:colors.text,paddingHorizontal:12,marginTop:6,marginBottom:12},error:{color:colors.error},link:{color:colors.softViolet,padding:10,textAlign:"center"}});
