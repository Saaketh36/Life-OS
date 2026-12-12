import { useCallback, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Link, useFocusEffect } from "expo-router";
import { supabase } from "@/infrastructure/supabase/client";
import { loadDashboard, type DashboardData } from "@/features/dashboard/dashboardRepository";
import { formatPaise } from "@/features/finance/domain/money";
import { ActionButton, AppText, Card, HeroCard } from "@/shared/components/Primitives";
import { colors } from "@/shared/theme/tokens";

function safeDate(value: Date, timeZone?: string, options?: Intl.DateTimeFormatOptions): string {
  try {
    return new Intl.DateTimeFormat("en-IN", { ...options, ...(timeZone ? { timeZone } : {}) }).format(value);
  } catch {
    return "Date unavailable";
  }
}

function safeTime(value: Date, timeZone: string): string {
  try {
    return value.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone });
  } catch {
    return "Time unavailable";
  }
}

function safeMoney(value: string | undefined, hidden: boolean): string {
  if (hidden) return "••••••";
  if (typeof value !== "string" || !/^-?\d{1,19}$/.test(value)) return "—";
  try {
    return formatPaise(BigInt(value));
  } catch {
    return "—";
  }
}

function safePercent(spent: string, limit: string): number | null {
  try {
    const spentMinor = BigInt(spent);
    const limitMinor = BigInt(limit);
    if (limitMinor <= 0n || spentMinor < 0n) return null;
    return Math.min(100, Number(spentMinor * 100n / limitMinor));
  } catch {
    return null;
  }
}

export default function Home() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [hidden, setHidden] = useState(false);
  const requestSequence = useRef(0);

  const refresh = useCallback(async () => {
    const requestId = ++requestSequence.current;
    setError("");
    setLoading(true);
    try {
      const next = await loadDashboard();
      if (requestId !== requestSequence.current) return;
      setData(next);
      setHidden(next.profile.privacy_mode);
    } catch (caught) {
      if (requestId !== requestSequence.current) return;
      setError(caught instanceof Error ? caught.message : "Dashboard could not be refreshed. Please retry.");
    } finally {
      if (requestId === requestSequence.current) setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    void refresh();
    return () => { requestSequence.current += 1; };
  }, [refresh]));

  const timeZone = data?.profile.reporting_timezone;
  const today = safeDate(new Date(), timeZone, { weekday: "long", day: "numeric", month: "long" });

  return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.page}>
    <View style={s.top}>
      <AppText style={s.brand}><AppText style={s.mark}>◈</AppText> LifeOS</AppText>
      <Pressable accessibilityRole="button" accessibilityLabel={hidden ? "Show balances" : "Hide balances"}
        onPress={() => setHidden((current) => !current)} style={s.icon}>
        <AppText>{hidden ? "○" : "◉"}</AppText>
      </Pressable>
    </View>
    <AppText style={s.muted}>{today}</AppText>
    <AppText style={s.title}>Good afternoon{data?.profile.display_name ? `, ${data.profile.display_name}` : ""}</AppText>

    {error ? <Card>
      <AppText accessibilityRole="alert" style={s.error}>{error}</AppText>
      <ActionButton label="Retry" secondary onPress={() => void refresh()} />
      <Link href="/login" style={s.link}>Sign in</Link>
    </Card> : null}

    <HeroCard>
      <AppText style={s.muted}>Total balance</AppText>
      {loading ? <ActivityIndicator color={colors.accent} accessibilityLabel="Loading dashboard" />
        : <AppText style={s.balance}>{data ? safeMoney(data.summary.balance_minor, hidden) : "—"}</AppText>}
      <AppText style={s.muted}>{data
        ? `As of ${safeTime(new Date(data.as_of), data.profile.reporting_timezone)} · INR`
        : "Sign in to see your private totals."}</AppText>
    </HeroCard>

    <View style={s.row}>
      <Card style={s.stat}><AppText style={s.muted}>This month’s income</AppText>
        <AppText style={s.metric}>{data ? safeMoney(data.summary.income_minor, hidden) : "—"}</AppText></Card>
      <Card style={s.stat}><AppText style={s.muted}>This month’s spending</AppText>
        <AppText style={s.metric}>{data ? safeMoney(data.summary.expense_minor, hidden) : "—"}</AppText></Card>
    </View>

    <View style={s.rowHead}><AppText style={s.section}>Budgets</AppText><Link href="/finance" style={s.link}>Finance &gt;</Link></View>
    {!loading && data?.budgets.length
      ? data.budgets.slice(0, 3).map((budget) => {
        const percentage = safePercent(budget.spent_minor, budget.limit_minor);
        return <Card key={budget.budget_id}>
          <View style={s.rowHead}><AppText>{budget.category_name}</AppText>
            <AppText style={s.muted}>{hidden ? "••••" : percentage === null ? "—" : `${percentage}%`}</AppText></View>
          <View style={s.progress}><View style={[s.fill, { width: `${percentage ?? 0}%` }]} /></View>
          <AppText style={s.muted}>{hidden ? "Amounts hidden" : `${safeMoney(budget.spent_minor, false)} spent of ${safeMoney(budget.limit_minor, false)}`}</AppText>
        </Card>;
      })
      : <Card><AppText style={s.muted}>{loading ? "Loading budgets…" : "Budgets will appear here when you create them."}</AppText></Card>}

    <View style={s.rowHead}><AppText style={s.section}>Recent activity</AppText><Link href="/finance" style={s.link}>See finance &gt;</Link></View>
    {loading ? <ActivityIndicator color={colors.accent} />
      : data?.recent_transactions.length
        ? data.recent_transactions.slice(0, 5).map((transaction) => <View key={transaction.id} style={s.activity}>
          <View><AppText>{hidden ? "Activity hidden" : transaction.note || transaction.kind}</AppText>
            <AppText style={s.muted}>{safeDate(new Date(transaction.occurred_at), timeZone)} | {transaction.kind}</AppText></View>
          <AppText style={transaction.kind === "income" ? s.income : undefined}>
            {hidden ? "••••" : `${transaction.kind === "expense" ? "−" : transaction.kind === "income" ? "+" : ""}${safeMoney(transaction.amount_minor, false)}`}
          </AppText>
        </View>)
        : <Card><AppText style={s.muted}>Your transactions will appear here.</AppText></Card>}

    <View style={s.rowHead}><AppText style={s.section}>Quick actions</AppText></View>
    <Link href="/quick-add" style={s.quick}>＋ Add a transaction</Link>
    <ActionButton label="Sign out" secondary onPress={() => {
      void supabase?.auth.signOut()
        .then(({ error: signOutError }) => { if (signOutError) setError("Could not sign out. Please try again."); })
        .catch(() => setError("Could not sign out. Please try again."));
    }} />
  </ScrollView>;
}

const s = StyleSheet.create({
  page: { maxWidth: 1060, width: "100%", alignSelf: "center", padding: 20, gap: 16, paddingBottom: 40 },
  top: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  brand: { fontWeight: "700", fontSize: 19 }, mark: { color: colors.accent },
  icon: { minWidth: 48, minHeight: 48, alignItems: "center", justifyContent: "center", borderRadius: 24, backgroundColor: colors.elevated },
  muted: { color: colors.secondaryText }, title: { fontSize: 27, fontWeight: "700", color: colors.text },
  balance: { fontSize: 32, fontWeight: "700", color: colors.text, marginVertical: 4 },
  row: { flexDirection: "row", gap: 12 }, stat: { flex: 1 }, metric: { fontSize: 19, color: colors.text, fontWeight: "600" },
  section: { fontWeight: "700", fontSize: 18 }, rowHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  link: { color: colors.softViolet, paddingVertical: 10 }, progress: { height: 5, backgroundColor: colors.elevated, borderRadius: 5, overflow: "hidden" },
  fill: { height: "100%", backgroundColor: colors.accent, borderRadius: 5 },
  activity: { minHeight: 58, borderBottomWidth: 1, borderColor: colors.border, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  income: { color: colors.success, fontWeight: "600" }, error: { color: colors.error },
  quick: { color: colors.softViolet, backgroundColor: colors.surface, padding: 16, borderRadius: 14, overflow: "hidden", textAlign: "center" },
});
