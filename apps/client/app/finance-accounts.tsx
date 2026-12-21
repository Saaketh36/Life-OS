import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { router } from "expo-router";
import * as Crypto from "expo-crypto";
import { AuthBoundary } from "@/features/auth/AuthBoundary";
import { FinanceActionError } from "@/features/finance/data/financeMutation";
import { loadAccountBalances, updateAccount, type AccountBalance } from "@/features/finance/data/financeAccounts";
import { formatPaise } from "@/features/finance/domain/money";
import { AppText, ActionButton, Card } from "@/shared/components/Primitives";
import { colors } from "@/shared/theme/tokens";

export default function AccountsRoute() { return <AuthBoundary><AccountManager /></AuthBoundary>; }

function AccountManager() {
  const [accounts, setAccounts] = useState<AccountBalance[] | null>(null);
  const [selected, setSelected] = useState<AccountBalance | null>(null);
  const [name, setName] = useState("");
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const pending = useRef<{ id: string; account: AccountBalance; name: string; archive: boolean } | null>(null);
  const refresh = useCallback(async () => {
    setLoading(true); setError("");
    try { const result = await loadAccountBalances(); setAccounts(result); setSelected(current => result.find(a => a.id === current?.id) ?? null); }
    catch { setAccounts(null); setError("Account balances could not be loaded. Retry."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  async function save(archive: boolean, needsConfirmation = false) {
    if (!selected || busy) return;
    if (needsConfirmation && !confirmArchive && !pending.current) { setConfirmArchive(true); return; }
    const request = pending.current ?? { id: Crypto.randomUUID(), account: selected, name, archive };
    pending.current = request; setBusy(true); setError("");
    try { await updateAccount(request.account, request.name, request.archive, request.id); pending.current = null; setConfirmArchive(false); await refresh(); }
    catch (caught) {
      const message = caught instanceof Error ? caught.message : "Account update could not be confirmed. Retry the same request.";
      if (caught instanceof FinanceActionError) pending.current = null;
      setError(message);
    } finally { setBusy(false); }
  }
  return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.page}>
    <ActionButton label="Back to Finance" secondary onPress={() => router.canGoBack() ? router.back() : router.replace("/finance")} />
    <AppText accessibilityRole="header" style={styles.title}>Accounts</AppText>
    {error ? <Card><AppText accessibilityRole="alert" style={styles.error}>{error}</AppText><ActionButton label="Retry loading" secondary onPress={() => void refresh()} /></Card> : null}
    {loading ? <ActivityIndicator color={colors.accent} /> : accounts?.length === 0 ? <Card><AppText>No accounts yet. Create one in Finance.</AppText></Card>
      : accounts?.map(account => <Pressable accessibilityRole="button" key={account.id} onPress={() => {
        if (pending.current) return; setSelected(account); setName(account.name); setConfirmArchive(false);
      }}><Card><View style={styles.row}><AppText style={styles.heading}>{account.name} · {account.kind}</AppText><AppText>{formatPaise(BigInt(account.balance_minor))}</AppText></View>
        {account.archived_at ? <AppText style={styles.muted}>Archived · history retained</AppText> : null}
      </Card></Pressable>)}
    {selected && <Card><AppText style={styles.heading}>Manage {selected.name}</AppText>
      <AppText style={styles.muted}>Balance {formatPaise(BigInt(selected.balance_minor))} · Revision {selected.revision}</AppText>
      <ActionButton label="View account transactions" secondary onPress={() => router.push({ pathname: "/finance-history", params: { accountId: selected.id } } as never)} />
      <TextInput accessibilityLabel="Account name" style={styles.input} value={name} onChangeText={setName} editable={!busy && !pending.current} maxLength={60} />
      <ActionButton label={busy ? "Saving" : pending.current ? "Retry same update" : "Save account name"} disabled={busy} onPress={() => void save(pending.current?.archive ?? !!selected.archived_at)} />
      {selected.archived_at ? <ActionButton label="Restore account" secondary disabled={busy || !!pending.current} onPress={() => void save(false)} />
        : BigInt(selected.balance_minor) === 0n ? <>
          {confirmArchive ? <AppText>Archive this zero-balance account? Its records remain available.</AppText> : null}
          <ActionButton label={confirmArchive ? "Confirm archive" : "Archive account"} secondary disabled={busy || !!pending.current} onPress={() => void save(true, true)} />
          {confirmArchive ? <ActionButton label="Cancel" secondary disabled={busy} onPress={() => setConfirmArchive(false)} /> : null}
        </> : <AppText style={styles.muted}>Move the remaining balance before archiving.</AppText>}
    </Card>}
  </ScrollView>;
}
const styles = StyleSheet.create({
  page: { maxWidth: 880, alignSelf: "center", width: "100%", padding: 20, paddingBottom: 44, gap: 14 },
  title: { fontSize: 27, lineHeight: 36, fontWeight: "700" }, heading: { fontSize: 17, fontWeight: "700" },
  muted: { color: colors.secondaryText }, error: { color: colors.error },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 },
  input: { minHeight: 48, borderColor: colors.border, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, color: colors.text },
});
