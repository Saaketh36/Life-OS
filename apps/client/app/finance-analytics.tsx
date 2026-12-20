import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { AuthBoundary } from "@/features/auth/AuthBoundary";
import { ReportHeader, ReportOverview, useReportRange } from "@/features/finance/components/ReportRange";
import { progressPercent, monthlyBars } from "@/features/finance/data/financeAnalyticsContract";
import { loadAccountBalances, type AccountBalance } from "@/features/finance/data/financeAccounts";
import { formatPaise } from "@/features/finance/domain/money";
import { AppText, Card } from "@/shared/components/Primitives";
import { colors } from "@/shared/theme/tokens";

export default function AnalyticsRoute() { return <AuthBoundary><Analytics /></AuthBoundary>; }
function bar(value: string, maximum: string) {
  const max = BigInt(maximum);
  if (max <= 0n) return 0;
  const percent = BigInt(value) * 100n / max;
  return Number(percent > 100n ? 100n : percent);
}
function Analytics() {
  const range = useReportRange();
  const data = !range.loading && range.matches ? range.data : null;
  const [accounts, setAccounts] = useState<AccountBalance[] | null>(null);
  useEffect(() => {
    let active = true;
    void loadAccountBalances()
      .then(result => { if (active) setAccounts(result); })
      .catch(() => { if (active) setAccounts(null); });
    return () => { active = false; };
  }, []);
  const categoryMax = data?.categories.reduce((max, category) => BigInt(category.spent_minor) > max ? BigInt(category.spent_minor) : max, 0n).toString() ?? "0";
  const accountMax = accounts?.reduce((max, account) => BigInt(account.balance_minor) > max ? BigInt(account.balance_minor) : max, 0n).toString() ?? "0";
  return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.page}>
    <ReportHeader title="Finance insights" />
    <ReportOverview range={range} analytics />
    {data ? <>
      <Card><AppText style={styles.heading}>Monthly trends</AppText>
        {data.months.length === 0 ? <AppText>No months in this range.</AppText> : monthlyBars(data.months).map(month => <View key={month.month} style={styles.item}>
          <AppText>{month.month} · savings {formatPaise(BigInt(month.savings_minor))}</AppText>
          <AppText style={styles.muted}>Income {formatPaise(BigInt(month.income_minor))}</AppText>
          <View style={styles.track}><View style={[styles.income, { width: `${month.incomeWidth}%` }]} /></View>
          <AppText style={styles.muted}>Expenses {formatPaise(BigInt(month.expense_minor))}</AppText>
          <View style={styles.track}><View style={[styles.fill, { width: `${month.expenseWidth}%` }]} /></View>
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
  heading: { fontSize: 18, fontWeight: "700" },
  error: { color: colors.error },
  muted: { color: colors.secondaryText }, item: { paddingVertical: 9, gap: 5, borderBottomColor: colors.border, borderBottomWidth: 1 },
  track: { height: 8, backgroundColor: colors.elevated, borderRadius: 8, overflow: "hidden" },
  fill: { height: 8, backgroundColor: colors.accent }, over: { height: 8, backgroundColor: colors.error }, income: { height: 8, backgroundColor: colors.success },
});
