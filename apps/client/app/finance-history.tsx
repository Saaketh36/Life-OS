import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { AuthBoundary } from "@/features/auth/AuthBoundary";
import { loadHistory, type HistoryFilters, type HistoryPage } from "@/features/finance/data/financeHistory";
import { loadFinanceChoices } from "@/features/finance/data/financeRepository";
import { loadTags, type FinanceTag } from "@/features/finance/data/financeTags";
import { formatPaise } from "@/features/finance/domain/money";
import { ActionButton, AppText, Card } from "@/shared/components/Primitives";
import { colors } from "@/shared/theme/tokens";

export default function FinanceHistoryRoute() { return <AuthBoundary><FinanceHistory /></AuthBoundary>; }

function FinanceHistory() {
  const { accountId } = useLocalSearchParams<{ accountId?: string }>();
  const [filters, setFilters] = useState<HistoryFilters>({ sort: "newest", page: 0, accountId });
  const [page, setPage] = useState<HistoryPage | null>(null);
  const [choices, setChoices] = useState<{ accounts: { id: string; name: string }[]; categories: { id: string; name: string }[] }>({ accounts: [], categories: [] });
  const [tags, setTags] = useState<FinanceTag[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const requestSequence = useRef(0);
  const refresh = useCallback(async () => {
    const requestId = ++requestSequence.current;
    setBusy(true); setError("");
    try { const result = await loadHistory(filters); if (requestId === requestSequence.current) setPage(result); }
    catch { if (requestId === requestSequence.current) { setPage(null); setError("Transaction history is unavailable. Check your filters and retry."); } }
    finally { if (requestId === requestSequence.current) setBusy(false); }
  }, [filters]);
  useEffect(() => { const timer = setTimeout(() => void refresh(), 250); return () => { clearTimeout(timer); requestSequence.current++; }; }, [refresh]);
  useEffect(() => { let active = true; void loadFinanceChoices().then(result => {
    if (active) setChoices({ accounts: result.accounts ?? [], categories: result.categories ?? [] });
  }).catch(() => {}); return () => { active = false; }; }, []);
  useEffect(() => { let active = true; void loadTags().then(result => { if (active) setTags(result); }).catch(() => {}); return () => { active = false; }; }, []);
  function change(update: Partial<HistoryFilters>) { setFilters(current => ({ ...current, ...update, page: 0 })); }
  return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.page}>
    <ActionButton secondary label="Back to Finance" onPress={() => router.back()} />
    <AppText style={styles.title}>Transaction history</AppText>
    <Card><AppText>Search notes</AppText><TextInput accessibilityLabel="Search transaction notes" style={styles.input} placeholder="Description" placeholderTextColor={colors.secondaryText}
      value={filters.search ?? ""} onChangeText={search => change({ search })} />
      <AppText>Type</AppText><View style={styles.row}>{(["all", "income", "expense", "transfer"] as const).map(kind => <Chip key={kind} label={kind} active={(filters.kind ?? "all") === kind} onPress={() => change({ kind: kind === "all" ? undefined : kind })} />)}</View>
      <AppText>Sort</AppText><View style={styles.row}>{(["newest", "oldest", "amount_high", "amount_low"] as const).map(sort => <Chip key={sort} label={sort.replace("_", " ")} active={filters.sort === sort} onPress={() => change({ sort })} />)}</View>
      <AppText>Account</AppText><View style={styles.row}><Chip label="All" active={!filters.accountId} onPress={() => change({ accountId: undefined })} />{choices.accounts.map(a => <Chip key={a.id} label={a.name} active={filters.accountId === a.id} onPress={() => change({ accountId: a.id })} />)}</View>
      <AppText>Category</AppText><View style={styles.row}><Chip label="All" active={!filters.categoryId} onPress={() => change({ categoryId: undefined })} />{choices.categories.map(c => <Chip key={c.id} label={c.name} active={filters.categoryId === c.id} onPress={() => change({ categoryId: c.id })} />)}</View>
      <AppText>Tag</AppText><View style={styles.row}><Chip label="All" active={!filters.tagId} onPress={() => change({ tagId: undefined })} />{tags.map(tag => <Chip key={tag.id} label={tag.name} active={filters.tagId === tag.id} onPress={() => change({ tagId: tag.id })} />)}</View>
      <View style={styles.row}><TextInput accessibilityLabel="From date YYYY-MM-DD" style={[styles.input, styles.date]} placeholder="From YYYY-MM-DD" placeholderTextColor={colors.secondaryText} value={filters.from ?? ""} onChangeText={from => change({ from })} />
        <TextInput accessibilityLabel="Before date YYYY-MM-DD" style={[styles.input, styles.date]} placeholder="Before YYYY-MM-DD" placeholderTextColor={colors.secondaryText} value={filters.before ?? ""} onChangeText={before => change({ before })} /></View>
    </Card>
    {error ? <Card><AppText accessibilityRole="alert" style={styles.error}>{error}</AppText><ActionButton label="Retry" onPress={() => void refresh()} /></Card> : null}
    {busy ? <ActivityIndicator color={colors.accent} /> : page?.rows.length ? page.rows.map(transaction =>
      <Pressable accessibilityRole="button" key={transaction.id} onPress={() => router.push({ pathname: "/transaction/[id]", params: { id: transaction.id } } as never)}>
        <Card><View style={styles.item}><View><AppText>{transaction.note || transaction.kind}</AppText><AppText style={styles.muted}>{new Date(transaction.occurred_at).toLocaleDateString("en-IN")} · {transaction.status}</AppText></View>
          <AppText>{formatPaise(BigInt(transaction.amount_minor))}</AppText></View></Card>
      </Pressable>) : !error && !busy ? <Card><AppText>No transactions match these filters.</AppText></Card> : null}
    {!!page && <View style={styles.row}><ActionButton secondary disabled={busy || page.page === 0} label="Previous" onPress={() => setFilters(current => ({ ...current, page: Math.max(0, page.page - 1) }))} />
      <AppText>Page {page.page + 1} · {page.total} records</AppText>
      <ActionButton secondary disabled={busy || (page.page + 1) * page.pageSize >= page.total} label="Next" onPress={() => setFilters(current => ({ ...current, page: page.page + 1 }))} /></View>}
  </ScrollView>;
}
function Chip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ selected: active }} onPress={onPress} style={[styles.chip, active && styles.active]}><AppText>{label}</AppText></Pressable>;
}
const styles = StyleSheet.create({
  page: { maxWidth: 980, alignSelf: "center", width: "100%", padding: 20, paddingBottom: 44, gap: 14 }, title: { fontSize: 27, fontWeight: "700" },
  input: { minHeight: 48, borderWidth: 1, borderRadius: 12, borderColor: colors.border, color: colors.text, paddingHorizontal: 12 },
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }, date: { minWidth: 155, flex: 1 },
  chip: { borderColor: colors.border, borderWidth: 1, borderRadius: 20, backgroundColor: colors.elevated, padding: 9 },
  active: { borderColor: colors.accent }, item: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  muted: { color: colors.secondaryText }, error: { color: colors.error },
});
