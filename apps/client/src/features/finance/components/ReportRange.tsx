import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, TextInput, View } from "react-native";
import { router } from "expo-router";
import ChevronLeft from "lucide-react-native/icons/chevron-left";
import { ActionButton, AppText, Card, HeroCard } from "@/shared/components/Primitives";
import { colors, radius, space } from "@/shared/theme/tokens";
import { currentReportingPeriod, loadAnalytics } from "../data/financeAnalytics";
import type { FinanceAnalytics } from "../data/financeAnalyticsContract";
import { formatPaise } from "../domain/money";

type Range = { start: string; end: string };

export function useReportRange() {
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [data, setData] = useState<FinanceAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const generation = useRef(0);

  const request = useCallback(async (selection?: Range) => {
    const id = ++generation.current;
    setLoading(true);
    setError("");
    try {
      const period = selection ?? await currentReportingPeriod();
      if (generation.current !== id) return;
      setStart(period.start);
      setEnd(period.end);
      const result = await loadAnalytics(period.start, period.end);
      if (generation.current === id) setData(result);
    } catch (cause) {
      if (generation.current !== id) return;
      setData(null);
      setError(cause instanceof Error ? cause.message : "Couldn’t load the report. Try again.");
    } finally {
      if (generation.current === id) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void request();
    return () => { generation.current++; };
  }, [request]);

  return {
    start, end, setStart, setEnd, data, loading, error,
    matches: !!data && start === data.start && end === data.end,
    apply: () => void request(start || end ? { start, end } : undefined),
    reset: () => void request(),
  };
}

export function ReportHeader({ title }: { title: string }) {
  return <View>
    <Pressable accessibilityLabel="Back to Finance" accessibilityRole="button"
      onPress={() => router.canGoBack() ? router.back() : router.replace("/finance")}
      style={({ pressed }) => [s.back, pressed && { opacity: 0.7 }]}>
      <ChevronLeft size={20} color={colors.softViolet} />
      <AppText style={s.period}>Finance</AppText>
    </Pressable>
    <AppText accessibilityRole="header" style={s.title}>{title}</AppText>
  </View>;
}

export function ReportOverview({ range, disabled, analytics = false }: {
  range: ReturnType<typeof useReportRange>;
  disabled?: boolean;
  analytics?: boolean;
}) {
  return <View style={s.panels}>
    <View style={s.panel}><ReportRange range={range} disabled={disabled} analytics={analytics} /></View>
    {(range.matches || range.loading) && <View style={s.panel}>
      <ReportSummary data={range.data} loading={range.loading} showBalance={analytics} />
    </View>}
  </View>;
}

function ReportRange({ range, disabled = false, analytics = false }: {
  range: ReturnType<typeof useReportRange>;
  disabled?: boolean;
  analytics?: boolean;
}) {
  const busy = range.loading || disabled;
  return <Card>
    <View style={s.row}>
      <AppText accessibilityRole="header" style={s.heading}>Date range</AppText>
      {range.data && <AppText style={s.muted}>{range.data.timezone}</AppText>}
    </View>
    <View style={s.row}>
      {(["start", "end"] as const).map(field => (
        <View key={field} style={s.field}>
          <AppText style={s.label}>{field === "start" ? "From" : "Before"}</AppText>
          <TextInput accessibilityLabel={"Report " + field + (analytics ? " date" : "")}
            editable={!busy} style={s.input} placeholder="YYYY-MM-DD"
            placeholderTextColor={colors.secondaryText} autoCorrect={false}
            value={range[field]} onChangeText={field === "start" ? range.setStart : range.setEnd}
            onSubmitEditing={range.apply} />
        </View>
      ))}
    </View>
    <AppText style={s.muted}>The end date is excluded. Use YYYY-MM-DD.</AppText>
    <View style={s.row}>
      <View style={s.action}>
        <ActionButton secondary label="This month" disabled={busy} onPress={range.reset} />
      </View>
      <View style={s.action}>
        <ActionButton label={range.loading ? "Loading…" : "Show report"} disabled={busy} onPress={range.apply} />
      </View>
    </View>
    {!!range.error && <AppText accessibilityRole="alert" style={s.error}>{range.error}</AppText>}
    {!busy && range.data && !range.matches &&
      <AppText accessibilityLiveRegion="polite" style={s.warning}>Select Show report to apply your changes.</AppText>}
  </Card>;
}

function ReportSummary({ data, loading, showBalance = false }: {
  data: FinanceAnalytics | null;
  loading: boolean;
  showBalance?: boolean;
}) {
  if (loading) return <ActivityIndicator accessibilityLabel="Loading report" color={colors.accent} />;
  if (!data) return null;
  const { summary } = data;
  const lastDay = new Date(Date.parse(data.end) - 86_400_000);
  const date = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "UTC" });
  const net = BigInt(summary.net_savings_minor);
  return <HeroCard>
    <AppText style={s.period}>{date.format(new Date(data.start))} – {date.format(lastDay)}</AppText>
    <AppText style={s.label}>Net savings</AppText>
    <AppText style={[s.net, net < 0n && s.warning]}>{formatPaise(net)}</AppText>
    <View style={[s.row, s.breakdown]}>
      <View style={s.field}>
        <AppText style={s.positive}>Income</AppText>
        <AppText style={s.total}>{formatPaise(BigInt(summary.income_minor))}</AppText>
      </View>
      <View style={s.field}>
        <AppText style={s.period}>Expenses</AppText>
        <AppText style={s.total}>{formatPaise(BigInt(summary.expense_minor))}</AppText>
      </View>
    </View>
    {showBalance && <AppText style={s.muted}>Current balance {formatPaise(BigInt(summary.balance_minor))}</AppText>}
  </HeroCard>;
}

const s = StyleSheet.create({
  title: { fontSize: 27, lineHeight: 35, fontWeight: "700" },
  back: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 4, minHeight: 48, paddingRight: space.md },
  panels: { flexDirection: "row", flexWrap: "wrap", gap: space.md },
  panel: { flexGrow: 1, flexBasis: 370, maxWidth: "100%", minWidth: 0 },
  heading: { fontWeight: "700", fontSize: 18, lineHeight: 26 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: space.sm, justifyContent: "space-between", alignItems: "center" },
  field: { flexBasis: 145, flexGrow: 1, minWidth: 0, gap: space.xxs },
  action: { flexBasis: 150, flexGrow: 1 },
  label: { color: colors.text, fontWeight: "500" },
  input: { backgroundColor: colors.secondary, borderRadius: radius.control, color: colors.text,
    fontSize: 16, minHeight: 48, paddingHorizontal: space.sm, borderColor: colors.border, borderWidth: 1 },
  net: { fontSize: 30, lineHeight: 39, fontWeight: "700", fontVariant: ["tabular-nums"] },
  total: { fontSize: 18, lineHeight: 26, fontWeight: "600", fontVariant: ["tabular-nums"] },
  period: { color: colors.softViolet, fontWeight: "600" },
  breakdown: { paddingTop: space.sm, borderTopWidth: 1, borderColor: "#76508B" },
  muted: { color: colors.secondaryText },
  positive: { color: colors.success },
  warning: { color: colors.warning },
  error: { color: colors.error },
});
