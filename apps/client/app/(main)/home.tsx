import { PolarDeck } from "@/features/dashboard/PolarDeck";
import { VaultOverview } from "@/features/dashboard/VaultOverview";
import { SpendingReview } from "@/features/finance/components/SpendingReview";
import { offlineFinance } from "@/features/finance/offline/service";
import { useAuthOwner } from "@/features/auth/AuthBoundary";
import { ActivityRow } from "@/features/finance/components/ActivityRow";
import { type ComponentRef, useCallback, useEffect, useRef, useState } from "react";
import { reportingDayChanged } from "@/features/dashboard/dashboardData";
import { Alert, AppState, ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Switch, View } from "react-native";
import ArrowDownLeft from "lucide-react-native/icons/arrow-down-left";
import ArrowUpRight from "lucide-react-native/icons/arrow-up-right";
import Eye from "lucide-react-native/icons/eye";
import EyeOff from "lucide-react-native/icons/eye-off";
import RefreshCw from "lucide-react-native/icons/refresh-cw";
import { Link, router, useFocusEffect } from "expo-router";
import { supabase } from "@/infrastructure/supabase/client";
import {
  loadDashboard,
  loadPreferences,
  toggleReminders,
  type DashboardData,
} from "@/features/dashboard/dashboardRepository";
import { loadSevenDayForecast } from "@/features/finance/data/financeForecastRepository";
import { formatPaise } from "@/features/finance/domain/money";
import { ActionButton, AppText, Card } from "@/shared/components/Primitives";
import { colors } from "@/shared/theme/tokens";

import { recurringItems, goals } from "@/features/finance/data/financeAdvanced";
import { loadAccountBalances } from "@/features/finance/data/financeAccounts";
import { balanceAlerts, paymentAlerts, goalAlerts } from "@/features/dashboard/financeAlerts";
import { useReminderHistory } from "@/features/dashboard/useReminderHistory";
import { budgetAlerts } from "@/features/dashboard/budgetAlerts";

function safeDate(value: Date, timeZone?: string, options?: Intl.DateTimeFormatOptions): string {
  try {
    return new Intl.DateTimeFormat("en-IN", { ...options, ...(timeZone ? { timeZone } : {}) }).format(
      value,
    );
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
    return Math.min(100, Number((spentMinor * 100n) / limitMinor));
  } catch {
    return null;
  }
}

function ForecastPreview() {
  const [forecast, setForecast] = useState<Awaited<ReturnType<typeof loadSevenDayForecast>> | null>(
    null,
  );
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!attempt) return;
    let active = true;
    void loadSevenDayForecast()
      .then((result) => {
        if (active) setForecast(result);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [attempt]);

  if (!forecast) {
    if (attempt && !failed)
      return <ActivityIndicator color={colors.accent} accessibilityLabel="Loading forecast" />;
    return (
      <Pressable
        accessibilityRole="button"
        style={{ minHeight: 48, justifyContent: "center" }}
        onPress={() => {
          setFailed(false);
          setAttempt((value) => value + 1);
        }}
      >
        <AppText style={s.balanceLabel}>{failed ? "Forecast unavailable · Retry" : "Show seven-day forecast"}</AppText>
      </Pressable>
    );
  }

  const last = forecast.days[6];
  const net = forecast.days.reduce((sum, day) => sum + BigInt(day.expected_net_minor), 0n);
  return (
    <View>
      {forecast.status === "available" && last && (
        <>
          <AppText style={s.balanceLabel}>
            7-day forecast  {net > 0n ? "+" : ""}{safeMoney(net.toString(), false)}
          </AppText>
          <AppText style={s.muted}>Estimated balance on {last.date}</AppText>
          <AppText style={s.metric}>{safeMoney(last.projected_balance_minor, false)}</AppText>
          <AppText style={s.muted}>
            Estimated range {safeMoney(last.lower_balance_minor, false)} to{" "}
            {safeMoney(last.upper_balance_minor, false)}
          </AppText>
        </>
      )}
      <AppText style={s.muted}>{forecast.message}</AppText>
      <Link href="/finance-forecast" style={s.link}>
        View forecast details
      </Link>
    </View>
  );
}

export default function Home() {
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const offsets = useRef({ overview: 0, side: 0 });
  const owner = useAuthOwner();
  const [signingOut, setSigningOut] = useState(false);
  async function signOut() {
    if (!owner || !supabase || signingOut) return;
    setSigningOut(true);
    try {
      if (offlineFinance) {
        const pending = await offlineFinance.pending(owner).catch(() => null);
        if (!pending || pending.length) {
          const proceed = await new Promise<boolean>((resolve) =>
            Alert.alert(
              pending ? "Expenses awaiting sync" : "Could not check pending expenses",
              "Unsynced expenses stay locked to this account. Uninstalling LifeOS or losing this device can erase them.",
              [
                { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
                {
                  text: "Review and sync",
                  onPress: () => {
                    resolve(false);
                    router.push("/finance");
                  },
                },
                { text: "Sign out and keep locked", onPress: () => resolve(true) },
              ],
              { cancelable: true, onDismiss: () => resolve(false) },
            ),
          );
          if (!proceed) return;
        }
      }
      const session = await supabase.auth.getSession();
      if (session.data.session?.user.id !== owner) return;
      const result = await supabase.auth.signOut({ scope: "local" });
      if (result.error) throw result.error;
    } catch {
      setError("Could not sign out. Please try again.");
    } finally {
      setSigningOut(false);
    }
  }
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [preferences, setPreferences] = useState<Awaited<ReturnType<typeof loadPreferences>> | null>(
    null,
  );
  const [saveUnconfirmed, setSaveUnconfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [privacy, setHidden] = useState(false);
  const hidden = privacy || !preferences;
  const history = useReminderHistory();
  const [showHistory, setShowHistory] = useState(false);
  const alerts =
    preferences?.notifications_enabled && data && !loading && !error && !hidden
      ? budgetAlerts(data)
      : [];
  const [balances, setBalances] = useState<ReturnType<typeof balanceAlerts>>([]);
  const [expanded, setExpanded] = useState(false);
  const [payments, setPayments] = useState<ReturnType<typeof paymentAlerts>>([]);
  const [milestones, setMilestones] = useState<ReturnType<typeof goalAlerts>>([]);
  const [reminderError, setReminderError] = useState(false);
  const reminders = [
    ...alerts.map((item) => ({
      id: item.id,
      href: "/finance-analytics" as const,
      label: `${item.category} · ${item.threshold === 100 ? "Limit reached" : "At least 80% spent"}`,
    })),
    ...balances.map((item) => ({
      id: item.id,
      href: "/finance-accounts" as const,
      label: `${item.name} · ${BigInt(item.amount) < 0n ? "Negative balance" : "Zero balance"} · ${safeMoney(item.amount, hidden)}`,
    })),
    ...payments.map((item) => ({
      id: item.id,
      href: "/finance-recurring" as const,
      label: `Payment · ${safeMoney(item.amount, hidden)} · ${item.days < 0 ? "Overdue" : item.days === 0 ? "Due today" : "Due in " + item.days + (item.days === 1 ? " day" : " days")}`,
    })),
    ...milestones.map((item) => ({
      id: item.id,
      href: "/finance-goals" as const,
      label: `${item.name} · ${item.milestone}% saved`,
    })),
  ].map((item) => ({ ...item, dismissedAt: history.dismissedAt(item.id) }));
  const insights = reminders.filter((item) => item.dismissedAt === undefined);
  const dismissed = reminders
    .filter((item) => item.dismissedAt !== undefined)
    .sort((a, b) => Number(b.dismissedAt) - Number(a.dismissedAt));
  const requestSequence = useRef(0);
  const dayChanged = useRef<ReturnType<typeof reportingDayChanged> | null>(null);

  const refresh = useCallback(async () => {
    const requestId = ++requestSequence.current;
    const started = new Date();
    dayChanged.current = null;
    setError("");
    setLoading(true);
    setBalances([]);
    setPayments([]);
    setMilestones([]);
    setReminderError(false);
    try {
      const [next, settings] = await Promise.all([loadDashboard(), loadPreferences().catch(() => null)]);
      if (requestId !== requestSequence.current) return;
      dayChanged.current = reportingDayChanged(next.profile.reporting_timezone, started);
      setData(next);
      setPreferences(settings);
      if (settings) setSaveUnconfirmed(false);
      setHidden((current) => current || next.profile.privacy_mode || !!settings?.balance_hidden);
      if (!settings?.notifications_enabled) return;
      void Promise.allSettled([recurringItems(), goals(), loadAccountBalances()]).then(
        ([scheduled, savings, accounts]) => {
          if (requestSequence.current !== requestId) return;
          if (scheduled.status === "fulfilled") {
            setPayments(paymentAlerts(scheduled.value, next.profile.reporting_timezone));
          }
          if (savings.status === "fulfilled") setMilestones(goalAlerts(savings.value));
          if (accounts.status === "fulfilled") setBalances(balanceAlerts(accounts.value));
          setReminderError(
            [scheduled, savings, accounts].some((result) => result.status === "rejected"),
          );
        },
      );
    } catch (caught) {
      if (requestId !== requestSequence.current) return;
      setData(null);
      setPreferences(null);
      setError(
        caught instanceof Error ? caught.message : "Dashboard could not be refreshed. Please retry.",
      );
    } finally {
      if (requestId === requestSequence.current) setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void refresh();
      const unsubscribe = owner
        ? offlineFinance?.subscribe(owner, (committed) => {
            if (committed) void refresh();
          })
        : undefined;
      const checkDate = () => {
        const visible = Platform.OS === "web"
          ? document.visibilityState === "visible"
          : AppState.currentState === "active";
        if (visible && !savingRef.current && dayChanged.current?.(new Date())) void refresh();
      };
      const timer = setInterval(checkDate, 30_000);
      const appState = Platform.OS === "web" ? null : AppState.addEventListener("change", checkDate);
      if (Platform.OS === "web") document.addEventListener("visibilitychange", checkDate);
      return () => {
        clearInterval(timer);
        appState?.remove();
        if (Platform.OS === "web") document.removeEventListener("visibilitychange", checkDate);
        unsubscribe?.();
        requestSequence.current += 1;
      };
    }, [refresh, owner]),
  );

  async function changeReminders() {
    if (!preferences || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    const requestId = ++requestSequence.current;
    try {
      const saved = await toggleReminders(preferences);
      if (requestId !== requestSequence.current) return;
      setPreferences(saved);
      await refresh();
    } catch {
      if (requestId === requestSequence.current) {
        setSaveUnconfirmed(true);
        setPreferences(null);
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  const timeZone = data?.profile.reporting_timezone;
  const today = safeDate(new Date(), timeZone, { weekday: "long", day: "numeric", month: "long" });

  return (
    <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={s.page}>
      <View style={s.top}>
        <View style={s.greeting}>
          <AppText style={s.muted}>{today}</AppText>
          <AppText accessibilityRole="header" style={s.title}>
            LifeOS
          </AppText>
        </View>
        <Pressable
          accessibilityLabel="Refresh dashboard"
          accessibilityState={{ busy: loading, disabled: loading || saving }}
          accessibilityRole="button"
          disabled={loading || saving}
          style={s.icon}
          onPress={() => void refresh()}
        >
          <RefreshCw size={19} color={colors.secondaryText} />
        </Pressable>
        <Pressable
          disabled={!preferences}
          accessibilityState={{ disabled: !preferences }}
          accessibilityRole="button"
          style={s.icon}
          accessibilityLabel={hidden ? "Show balances" : "Hide balances"}
          onPress={() => setHidden((current) => !current)}
        >
          {hidden ? <EyeOff size={20} color={colors.text} /> : <Eye size={20} color={colors.text} />}
        </Pressable>
      </View>
      {error ? (
        <Card>
          <AppText accessibilityRole="alert" style={s.error}>
            {error}
          </AppText>
          <ActionButton label="Retry" secondary onPress={() => void refresh()} />
          <Link href="/login" style={s.link}>
            Sign in again
          </Link>
        </Card>
      ) : null}

      <View style={s.overview} onLayout={e => { offsets.current.overview = e.nativeEvent.layout.y; }}>
        <View style={s.summary}>
          <PolarDeck
            count={!hidden && !loading && !error && preferences?.notifications_enabled ? insights.length : undefined}
            onReminders={() => scroll.current?.scrollTo({ y: offsets.current.overview + offsets.current.side })}
          >
            <View style={s.rowHead}>
              <AppText style={s.balanceLabel}>Total balance</AppText>
              {data && (
                <AppText style={s.muted}>
                  As of {safeTime(new Date(data.as_of), data.profile.reporting_timezone)}
                </AppText>
              )}
            </View>
            {loading ? (
              <ActivityIndicator color={colors.accent} accessibilityLabel="Loading dashboard" />
            ) : (
              <AppText style={s.balance}>
                {data ? safeMoney(data.summary.balance_minor, hidden) : "—"}
              </AppText>
            )}
            {data && !hidden && !loading && !error && <ForecastPreview />}
          </PolarDeck>
          <View style={s.rowHead}>
            <AppText style={s.section}>Recent activity</AppText>
            <Link href="/finance-history" style={s.link}>
              View history
            </Link>
          </View>
          {loading ? (
            <ActivityIndicator color={colors.accent} />
          ) : data?.recent_transactions.length ? (
            data.recent_transactions
              .slice(0, 5)
              .map((transaction) => (
                <ActivityRow
                  key={transaction.id}
                  transaction={transaction}
                  timezone={timeZone}
                  hidden={hidden}
                />
              ))
          ) : (
            <Card>
              <AppText style={s.muted}>
                {error ? "Activity unavailable." : "Your transactions will appear here."}
              </AppText>
            </Card>
          )}
          <Card>
            <View style={s.cashFlow}>
              <View style={s.stat}>
                <View style={s.statLabel}>
                  <ArrowDownLeft color={colors.success} size={17} />
                  <AppText style={s.detail}>Income</AppText>
                </View>
                <AppText style={s.metric}>
                  {data ? safeMoney(data.summary.income_minor, hidden) : "—"}
                </AppText>
              </View>
              <View style={s.stat}>
                <View style={s.statLabel}>
                  <ArrowUpRight color={colors.softViolet} size={17} />
                  <AppText style={s.detail}>Spent</AppText>
                </View>
                <AppText style={s.metric}>
                  {data ? safeMoney(data.summary.expense_minor, hidden) : "—"}
                </AppText>
              </View>
            </View>
            <View style={s.rowHead}>
              <AppText style={s.detail}>Net this month</AppText>
              <AppText style={s.net}>
                {data ? safeMoney(data.summary.net_savings_minor, hidden) : "—"}
              </AppText>
            </View>
          </Card>
          {data && !hidden && !loading && !error && (
            <>
              <VaultOverview />
              <SpendingReview zone={data.profile.reporting_timezone} asOf={data.as_of} />
            </>
          )}
        </View>
        <View style={s.side} onLayout={e => { offsets.current.side = e.nativeEvent.layout.y; }}>
          {preferences?.notifications_enabled &&
            !hidden &&
            !loading &&
            !error &&
            (reminders.length > 0 || reminderError || history.failed) && (
              <Card>
                <AppText style={s.section}>Finance reminders</AppText>
                {(expanded ? insights : insights.slice(0, 3)).map((item, index) => (
                  <View key={item.id} style={s.reminder}>
                    <Link href={item.href} style={[s.link, s.greeting]}>
                      {item.label}
                    </Link>
                    <Pressable
                      disabled={history.busy}
                      accessibilityRole="button"
                      accessibilityLabel={`Dismiss reminder ${index + 1} of ${insights.length}`}
                      accessibilityState={{ disabled: history.busy }}
                      style={s.dismiss}
                      onPress={() => void history.change(item.id, true)}
                    >
                      <AppText style={s.muted}>Dismiss</AppText>
                    </Pressable>
                  </View>
                ))}
                {insights.length > 3 && (
                  <ActionButton
                    secondary
                    label={expanded ? "Show fewer" : `Show all ${insights.length} reminders`}
                    onPress={() => setExpanded((value) => !value)}
                  />
                )}
                {dismissed.length > 0 && (
                  <ActionButton
                    secondary
                    label={
                      showHistory ? "Hide dismissed" : `Dismissed on this device (${dismissed.length})`
                    }
                    onPress={() => setShowHistory((value) => !value)}
                  />
                )}
                {showHistory &&
                  dismissed.map((item, index) => (
                    <View key={item.id}>
                      <AppText>{item.label}</AppText>
                      <AppText style={s.muted}>
                        Dismissed {safeDate(new Date(Number(item.dismissedAt)), timeZone)}
                      </AppText>
                      <ActionButton
                        secondary
                        disabled={history.busy}
                        label={`Restore reminder ${index + 1} of ${dismissed.length}`}
                        onPress={() => void history.change(item.id, false)}
                      />
                    </View>
                  ))}
                {history.failed && (
                  <AppText accessibilityRole="alert" style={s.error}>
                    Couldn’t access reminder history on this device. Try again.
                  </AppText>
                )}
                {reminderError && (
                  <ActionButton
                    secondary
                    label="Some reminders unavailable · Retry"
                    onPress={() => void refresh()}
                  />
                )}
              </Card>
            )}
          {data &&
            !error &&
            (preferences ? (
              <Card>
              <View style={s.rowHead}>
                <AppText style={s.section}>In-app reminders</AppText>
                <Switch
                  accessibilityLabel="In-app reminders"
                  value={preferences.notifications_enabled}
                  thumbColor={
                    preferences.notifications_enabled ? colors.softViolet : colors.secondaryText
                  }
                  trackColor={{ false: colors.elevated, true: colors.deepViolet }}
                  disabled={loading || saving}
                  onValueChange={() => void changeReminders()}
                />
              </View>
              <AppText accessibilityLiveRegion="polite" style={s.muted}>
                {saving ? "Saving preferences…" : !preferences.notifications_enabled
                  ? "Finance reminders are off."
                  : hidden ? "Show balances to see Finance reminders here."
                  : "Finance reminders appear here when you open the dashboard."}
              </AppText>
              </Card>
            ) : (
              <Card>
                {saveUnconfirmed && (
                  <AppText accessibilityRole="alert" style={s.error}>
                    Could not confirm the change. Refresh to check the saved setting.
                  </AppText>
                )}
                <ActionButton
                  secondary
                  disabled={loading || saving}
                  label="Preferences unavailable · Refresh"
                  onPress={() => void refresh()}
                />
              </Card>
            ))}
          <View style={s.rowHead}>
            <AppText style={s.section}>Budgets</AppText>
            <Link href="/finance-analytics" style={s.link}>
              View budgets
            </Link>
          </View>
          {!loading && data?.budgets.length ? (
            data.budgets.slice(0, 3).map((budget) => {
              const percentage = safePercent(budget.spent_minor, budget.limit_minor);
              return (
                <Card key={budget.budget_id}>
                  <View style={s.rowHead}>
                    <AppText>{hidden ? "Budget" : budget.category_name}</AppText>
                    <AppText style={s.muted}>
                      {hidden ? "••••" : percentage === null ? "—" : `${percentage}%`}
                    </AppText>
                  </View>
                  <View style={s.progress}>
                    <View style={[s.fill, { width: hidden ? "0%" : `${percentage ?? 0}%` }]} />
                  </View>
                  <AppText style={s.muted}>
                    {hidden
                      ? "Amounts hidden"
                      : `${safeMoney(budget.spent_minor, false)} spent of ${safeMoney(budget.limit_minor, false)}`}
                  </AppText>
                </Card>
              );
            })
          ) : (
            <Card>
              <AppText style={s.muted}>
                {loading
                  ? "Loading budgets…"
                  : error
                    ? "Budgets unavailable."
                    : "Budgets will appear here when you create them."}
              </AppText>
            </Card>
          )}
        </View>
      </View>
      <Link href="/quick-add" style={s.quick}>
        ＋ Add a transaction
      </Link>
      <ActionButton
        label={signingOut ? "Signing out…" : "Sign out of this session"}
        secondary
        disabled={signingOut || !owner}
        onPress={() => void signOut()}
      />
    </ScrollView>
  );
}

const s = StyleSheet.create({
  reminder: { flexDirection: "row", alignItems: "center", gap: 10 },
  dismiss: { minHeight: 48, justifyContent: "center", paddingHorizontal: 4 },
  page: { maxWidth: 1060, width: "100%", alignSelf: "center", padding: 20, gap: 16, paddingBottom: 40 },
  top: { gap: 8, flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  greeting: { flex: 1, minWidth: 0, gap: 3 },
  overview: { flexDirection: "row", flexWrap: "wrap", gap: 20 },
  summary: { flexBasis: 380, flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 12 },
  side: { flexBasis: 320, flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 12 },
  balanceLabel: { color: colors.softViolet, fontWeight: "600" },
  cashFlow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
    paddingVertical: 14,
    borderColor: "#24435D",
    borderTopWidth: 1,
    borderBottomWidth: 1,
  },
  statLabel: { flexDirection: "row", alignItems: "center", gap: 4 },
  detail: { fontSize: 14, color: "#C5DAEC" },
  net: { fontWeight: "600", fontVariant: ["tabular-nums"] },
  icon: {
    minWidth: 48,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 24,
    backgroundColor: colors.secondary,
  },
  muted: { color: colors.secondaryText },
  title: { fontSize: 25, lineHeight: 32, fontWeight: "700", color: colors.text },
  balance: { fontSize: 39, lineHeight: 49, fontWeight: "700", color: colors.text, marginVertical: 4 },
  stat: { flexGrow: 1, flexBasis: 110, gap: 4 },
  metric: {
    fontSize: 18,
    lineHeight: 25,
    fontVariant: ["tabular-nums"],
    color: colors.text,
    fontWeight: "600",
  },
  section: { fontWeight: "700", fontSize: 18 },
  rowHead: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    alignItems: "center",
    justifyContent: "space-between",
  },
  link: { color: colors.softViolet, minHeight: 48, paddingVertical: 12 },
  progress: { height: 5, backgroundColor: colors.elevated, borderRadius: 5, overflow: "hidden" },
  fill: { height: "100%", backgroundColor: colors.accent, borderRadius: 5 },
  error: { color: colors.error },
  quick: {
    color: colors.softViolet,
    backgroundColor: colors.surface,
    padding: 16,
    borderRadius: 14,
    overflow: "hidden",
    textAlign: "center",
  },
});
