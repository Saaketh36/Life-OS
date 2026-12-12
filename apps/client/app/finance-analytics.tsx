import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { router } from "expo-router";
import { AuthBoundary } from "@/features/auth/AuthBoundary";
import { currentReportingPeriod, loadAnalytics } from "@/features/finance/data/financeAnalytics";
import { progressPercent, type FinanceAnalytics } from "@/features/finance/data/financeAnalyticsContract";
import { loadAccountBalances, type AccountBalance } from "@/features/finance/data/financeAccounts";
import { formatPaise } from "@/features/finance/domain/money";
import { ActionButton, AppText, Card } from "@/shared/components/Primitives";
import { colors } from "@/shared/theme/tokens";

export default function AnalyticsRoute() { return <AuthBoundary><Analytics /></AuthBoundary>; }
function bar(value: string, maximum: string) {
  const max = BigInt(maximum);
  if (max <= 0n) return 0;
  const percent = BigInt(value) * 100n / max;
  return Number(percent > 100n ? 100n : percent);
}
function Analytics() {
  const [from, setFrom] = useState("");
  const [end, setEnd] = useState("");
  const [data, setData] = useState<FinanceAnalytics | null>(null);
  const [accounts, setAccounts] = useState<AccountBalance[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const refresh = useCallback(async (start: string, stop: string) => {
    setBusy(true); setError("");
    try { setData(await loadAnalytics(start, stop)); }
    catch (caught) { setData(null); setError(caught instanceof Error ? caught.message : "Analytics unavailable. Retry."); }
    finally { setBusy(false); }
  }, []);
  useEffect(() => { let active = true; void currentReportingPeriod().then(period => {
    if (!active) return; setFrom(period.start); setEnd(period.end); void refresh(period.start, period.end);
  }).catch(() => { if (active) setError("Reporting period unavailable. Retry."); });
  void loadAccountBalances().then(result => { if (active) setAccounts(result); }).catch(() => { if (active) setAccounts(null); });
  return () => { active = false; }; }, [refresh]);
  const topExpense = data?.months.reduce((max, month) => BigInt(month.expense_minor) > max ? BigInt(month.expense_minor) : max, 0n).toString() ?? "0";
  const topIncome = data?.months.reduce((max, month) => BigInt(month.income_minor) > max ? BigInt(month.income_minor) : max, 0n).toString() ?? "0";
  const categoryMax = data?.categories.reduce((max, category) => BigInt(category.spent_minor) > max ? BigInt(category.spent_minor) : max, 0n).toString() ?? "0";
  const accountMax = accounts?.reduce((max, account) => BigInt(account.balance_minor) > max ? BigInt(account.balance_minor) : max, 0n).toString() ?? "0";
  return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.page}>
    <ActionButton label="Back to Finance" secondary onPress={() => router.back()} />
    <AppText style={styles.title}>Finance insights</AppText>
    <Card><AppText style={styles.heading}>Reporting range</AppText><AppText style={styles.muted}>Dates use your reporting timezone. End date is exclusive.</AppText>
      <View style={styles.row}><TextInput accessibilityLabel="Report start date" style={[styles.input, styles.date]} placeholder="Start YYYY-MM-DD" placeholderTextColor={colors.secondaryText} value={from} onChangeText={setFrom} />
        <TextInput accessibilityLabel="Report end date" style={[styles.input, styles.date]} placeholder="End YYYY-MM-DD" placeholderTextColor={colors.secondaryText} value={end} onChangeText={setEnd} /></View>
      <ActionButton label={busy ? "Loading" : "Show report"} disabled={busy} onPress={() => void refresh(from, end)} /></Card>
    {error ? <Card><AppText accessibilityRole="alert" style={styles.error}>{error}</AppText></Card> : null}
    {busy ? <ActivityIndicator color={colors.accent} /> : data ? <>
      <Card><AppText style={styles.heading}>Income and expenses</AppText>
        <AppText>Income {formatPaise(BigInt(data.summary.income_minor))}</AppText>
        <AppText>Expenses {formatPaise(BigInt(data.summary.expense_minor))}</AppText>
        <AppText>Net savings {formatPaise(BigInt(data.summary.net_savings_minor))}</AppText>
        <AppText style={styles.muted}>Current account balance {formatPaise(BigInt(data.summary.balance_minor))}</AppText></Card>
      <Card><AppText style={styles.heading}>Monthly trends</AppText>
        {data.months.length === 0 ? <AppText>No months in this range.</AppText> : data.months.map(month => <View key={month.month} style={styles.item}>
          <AppText>{month.month} · savings {formatPaise(BigInt(month.savings_minor))}</AppText>
          <AppText style={styles.muted}>Income {formatPaise(BigInt(month.income_minor))}</AppText>
          <View style={styles.track}><View style={[styles.income, { width: `${bar(month.income_minor, topIncome)}%` }]} /></View>
          <AppText style={styles.muted}>Expenses {formatPaise(BigInt(month.expense_minor))}</AppText>
          <View style={styles.track}><View style={[styles.fill, { width: `${bar(month.expense_minor, topExpense)}%` }]} /></View>
        </View>)}</Card>
      <Card><AppText style={styles.heading}>Category spending</AppText>
        {data.categories.length === 0 ? <AppText>No expenses in this range.</AppText> : data.categories.map(category => <View key={category.category_id} style={styles.item}>
          <AppText>{category.name} · {formatPaise(BigInt(category.spent_minor))}</AppText>
          <View style={styles.track}><View style={[styles.fill, { width: `${bar(category.spent_minor, categoryMax)}%` }]} /></View>
        </View>)}</Card>
      <Card><AppText style={styles.heading}>Budget history</AppText>
        {data.budgets.length === 0 ? <AppText>No budgets in this range.</AppText> : data.budgets.map(budget => {
          const remaining = BigInt(budget.limit_minor) - BigInt(budget.spent_minor);
          return <View key={budget.id} style={styles.item}><AppText>{budget.period_start} · {budget.category_name}</AppText>
            <AppText>{formatPaise(BigInt(budget.spent_minor))} of {formatPaise(BigInt(budget.limit_minor))}</AppText>
            <View style={styles.track}><View style={[remaining < 0n ? styles.over : styles.fill, { width: `${progressPercent(budget.spent_minor, budget.limit_minor)}%` }]} /></View>
            <AppText style={remaining < 0n ? styles.error : styles.muted}>{remaining < 0n ? "Over budget" : "Remaining"} {formatPaise(remaining < 0n ? -remaining : remaining)}</AppText>
          </View>;
        })}</Card>
      <Card><AppText style={styles.heading}>Account balance distribution</AppText>
        {accounts === null ? <AppText>Account distribution unavailable. Retry later.</AppText> : accounts.length === 0 ? <AppText>No accounts yet.</AppText>
          : accounts.map(account => <View key={account.id} style={styles.item}><AppText>{account.name} · {formatPaise(BigInt(account.balance_minor))}</AppText>
            {BigInt(account.balance_minor) > 0n && <View style={styles.track}><View style={[styles.fill, { width: `${bar(account.balance_minor, accountMax ?? "0")}%` }]} /></View>}
          </View>)}</Card>
    </> : null}
  </ScrollView>;
}
const styles = StyleSheet.create({
  page: { maxWidth: 980, width: "100%", alignSelf: "center", padding: 20, paddingBottom: 44, gap: 14 },
  title: { fontSize: 27, fontWeight: "700" }, heading: { fontSize: 18, fontWeight: "700" },
  muted: { color: colors.secondaryText }, error: { color: colors.error }, row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  input: { minHeight: 48, borderColor: colors.border, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, color: colors.text },
  date: { minWidth: 150, flex: 1 }, item: { paddingVertical: 9, gap: 5, borderBottomColor: colors.border, borderBottomWidth: 1 },
  track: { height: 8, backgroundColor: colors.elevated, borderRadius: 8, overflow: "hidden" },
  fill: { height: 8, backgroundColor: colors.accent }, over: { height: 8, backgroundColor: colors.error }, income: { height: 8, backgroundColor: colors.success },
});
