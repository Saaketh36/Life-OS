import { useEffect, useRef, useState } from "react";
import { Alert, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import { AuthBoundary } from "@/features/auth/AuthBoundary";
import { ReportHeader, ReportOverview, useReportRange } from "@/features/finance/components/ReportRange";
import { loadFinanceChoices } from "@/features/finance/data/financeRepository";
import { loadHistory } from "@/features/finance/data/financeHistory";
import { collectFinancePages } from "@/features/finance/data/financePages";
import { transactionCsv } from "@/features/finance/data/financeReportCsv";
import { saveAndroidCsvFile } from "@/features/finance/data/androidCsvExport";
import { ActionButton, AppText, Card } from "@/shared/components/Primitives";
import { colors, radius, space } from "@/shared/theme/tokens";

export default function ReportsRoute() {
  return <AuthBoundary><Reports /></AuthBoundary>;
}

type Choice = { id: string; name: string };

function FilterOptions({ label, all, choices, selected, onSelect, disabled }: {
  label: string;
  all: string;
  choices: Choice[];
  selected: string;
  onSelect: (id: string) => void;
  disabled: boolean;
}) {
  return <View style={s.group}>
    <AppText style={s.label}>{label}</AppText>
    <View style={s.options}>
      {[{ id: "", name: all }, ...choices].map(({ id, name }) => (
        <Pressable key={id} accessibilityLabel={name} accessibilityRole="button"
          accessibilityState={{ selected: selected === id, disabled }} disabled={disabled}
          onPress={() => onSelect(id)}
          style={({ pressed }) => [s.option, selected === id && s.chosen, pressed && s.pressed]}>
          <AppText style={selected === id ? s.selected : s.optionText}>
            {selected === id ? "✓ " : ""}{name}
          </AppText>
        </Pressable>
      ))}
    </View>
  </View>;
}

function requestBrowserDownload(csv: string, baseName: string) {
  const file = new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(file);
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = baseName + ".csv";
    link.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

function Reports() {
  const range = useReportRange();
  const [account, setAccount] = useState("");
  const [category, setCategory] = useState("");
  const [choices, setChoices] = useState<Awaited<ReturnType<typeof loadFinanceChoices>> | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const running = useRef(false);
  const active = useRef(false);

  useEffect(() => {
    let current = true;
    active.current = true;
    void loadFinanceChoices()
      .then(result => { if (current) setChoices(result); })
      .catch(() => { if (current) setChoices({ accounts: null, categories: null }); });
    return () => { current = false; active.current = false; };
  }, [attempt]);

  useEffect(() => {
    setError("");
    setMessage("");
  }, [range.start, range.end, account, category]);

  const ready = range.matches && !range.loading && !!choices?.accounts && !!choices.categories;
  async function exportCsv() {
    const data = range.data;
    if (!active.current || running.current || !ready || !data || !choices?.accounts || !choices.categories) return;
    running.current = true;
    setExporting(true);
    setError("");
    setMessage("");
    try {
      const transactions = await collectFinancePages(page => {
        if (!active.current) throw new Error("Report closed.");
        return loadHistory({
          from: data.start, before: data.end, accountId: account || undefined,
          categoryId: category || undefined, page,
        }, { pageSize: 500, reportingTimezone: data.timezone });
      }, 2000, "This report has over 2,000 transactions. Choose a shorter date range before exporting.");
      if (!active.current) return;
      const accounts = new Map(choices.accounts.map(row => [row.id, row.name]));
      const categories = new Map(choices.categories.map(row => [row.id, row.name]));
      const csv = transactionCsv(transactions.map(tx => ({
        date: tx.occurred_at, type: tx.kind, amount_minor: tx.amount_minor, status: tx.status,
        account: accounts.get(tx.account_id) ?? tx.account_id,
        destination: tx.destination_account_id ? accounts.get(tx.destination_account_id) ?? tx.destination_account_id : "",
        category: tx.category_id ? categories.get(tx.category_id) ?? tx.category_id : "",
        description: tx.note ?? "",
      })));
      const baseName = "lifeos-finance-" + data.start + "-" + data.end;
      const count = transactions.length + (transactions.length === 1 ? " transaction" : " transactions");
      if (Platform.OS === "web") {
        requestBrowserDownload(csv, baseName);
        setMessage("Download requested for " + count + ". Check your browser’s downloads.");
      } else if (Platform.OS === "android") {
        const saved = await saveAndroidCsvFile({
          requestDirectoryPermissionsAsync: () => FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync(),
          createFileAsync: (directory, name, type) => FileSystem.StorageAccessFramework.createFileAsync(directory, name, type),
          writeAsStringAsync: (uri, contents) => FileSystem.writeAsStringAsync(uri, contents, { encoding: FileSystem.EncodingType.UTF8 }),
          utf8Encoding: FileSystem.EncodingType.UTF8,
        }, csv, baseName);
        if (active.current) setMessage(saved ? "Saved " + count + " to your chosen folder." : "Export cancelled.");
      } else {
        throw new Error("CSV export is unavailable on this device.");
      }
    } catch (cause) {
      if (active.current) setError(cause instanceof Error ? cause.message : "CSV export unavailable. Retry.");
    } finally {
      running.current = false;
      if (active.current) setExporting(false);
    }
  }

  function confirmExport() {
    if (Platform.OS === "web") { void exportCsv(); return; }
    Alert.alert("Save private finance report?", "Choose a trusted folder. The file includes account names, amounts and descriptions.", [
      { text: "Cancel", style: "cancel" }, { text: "Save CSV", onPress: () => void exportCsv() },
    ]);
  }

  return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.page}>
    <ReportHeader title="Financial reports" />
    <ReportOverview range={range} disabled={exporting} />
    {range.data && <Card>
      <AppText accessibilityRole="header" style={s.heading}>Export transactions</AppText>
      <AppText style={s.muted}>Filters apply to the CSV only. It includes posted and void transactions, amounts and descriptions.</AppText>
      {!choices ? <AppText>Loading filters…</AppText> : choices.accounts && choices.categories ? <>
        <FilterOptions label="Account" all="All accounts" choices={choices.accounts}
          selected={account} onSelect={setAccount} disabled={exporting} />
        <FilterOptions label="Category" all="All categories" choices={choices.categories}
          selected={category} onSelect={setCategory} disabled={exporting} />
      </> : <>
        <AppText accessibilityRole="alert" style={s.error}>Couldn’t load export filters.</AppText>
        <ActionButton label="Retry filters" secondary onPress={() => { setChoices(null); setAttempt(n => n + 1); }} />
      </>}
      {!!error && <AppText accessibilityRole="alert" style={s.error}>{error}</AppText>}
      {!!message && <AppText accessibilityLiveRegion="polite">{message}</AppText>}
      <ActionButton label={exporting ? "Preparing CSV…" : "Export CSV"} disabled={!ready || exporting} onPress={confirmExport} />
    </Card>}
  </ScrollView>;
}

const s = StyleSheet.create({
  page: { maxWidth: 900, width: "100%", alignSelf: "center", padding: space.md, paddingBottom: 44, gap: space.md },
  heading: { fontSize: 19, lineHeight: 27, fontWeight: "700" },
  muted: { color: colors.secondaryText },
  error: { color: colors.error },
  group: { gap: space.xs, paddingVertical: space.xs },
  label: { fontWeight: "600" },
  options: { flexDirection: "row", flexWrap: "wrap", gap: space.xs },
  option: { minHeight: 48, maxWidth: "100%", justifyContent: "center", paddingHorizontal: space.sm,
    paddingVertical: space.xs, borderRadius: radius.control, borderWidth: 1, borderColor: colors.border },
  chosen: { borderColor: colors.accent, backgroundColor: colors.elevated },
  pressed: { opacity: 0.75 },
  selected: { fontWeight: "600", color: colors.softViolet },
  optionText: { color: colors.text },
});
