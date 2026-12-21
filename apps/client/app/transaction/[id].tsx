import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { AuthBoundary } from "@/features/auth/AuthBoundary";
import { VoidTransaction } from "@/features/finance/components/VoidTransaction";
import { loadTransaction, loadTransactionAudit, newEditOperationId, updateTransaction, type AuditEntry, type TransactionDetail, type TransactionEdit } from "@/features/finance/data/financeHistory";
import { loadFinanceChoices } from "@/features/finance/data/financeRepository";
import { FinanceActionError } from "@/features/finance/data/financeMutation";
import { formatPaise } from "@/features/finance/domain/money";
import { createTag, loadTags, loadTransactionTags, setTransactionTags, type FinanceTag } from "@/features/finance/data/financeTags";
import { ActionButton, AppText, Card } from "@/shared/components/Primitives";
import { colors } from "@/shared/theme/tokens";

export default function TransactionRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <AuthBoundary><TransactionDetails key={id} id={id} /></AuthBoundary>;
}

function TransactionDetails({ id }: { id: string }) {
  const [item, setItem] = useState<TransactionDetail | null>(null);
  const [audit, setAudit] = useState<AuditEntry[] | null>(null);
  const [edit, setEdit] = useState<TransactionEdit | null>(null);
  const [accounts, setAccounts] = useState<{id:string;name:string;archived_at:string|null}[]>([]);
  const [categories, setCategories] = useState<{id:string;name:string;kind:string;archived_at:string|null}[]>([]);
  const [editing, setEditing] = useState(false);
  const [tags, setTags] = useState<FinanceTag[]>([]);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [tagsReady, setTagsReady] = useState(false);
  const [tagName, setTagName] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [auditLoading, setAuditLoading] = useState(true);
  const [message, setMessage] = useState("");
  const requestSequence = useRef(0);
  const pending = useRef<{ id: string; original: TransactionDetail; edit: TransactionEdit } | null>(null);
  const pendingTags = useRef<{ id: string; transactionId: string; revision: number; tags: string[] } | null>(null);
  const saving = useRef(false);
  const refresh = useCallback(async () => {
    const requestId = ++requestSequence.current;
    if (!id) { setItem(null); setMessage("Transaction could not be loaded. Retry."); setLoading(false); return; }
    setLoading(true);
    setTagsReady(false);
    setMessage("");
    try {
      const result = await loadTransaction(id);
      if (requestId !== requestSequence.current) return;
      setItem(result); setEdit({ amount: `${BigInt(result.amount_minor) / 100n}.${String(BigInt(result.amount_minor) % 100n).padStart(2, "0")}`,
        note: result.note ?? "", kind: result.kind, account_id: result.account_id, destination_account_id: result.destination_account_id,
        category_id: result.category_id, occurred_at: result.occurred_at }); setMessage("");
    } catch {
      if (requestId === requestSequence.current) { setItem(null); setMessage("Transaction could not be loaded. Retry."); }
      return;
    } finally {
      if (requestId === requestSequence.current) setLoading(false);
    }
    if (requestId !== requestSequence.current) return;
    setAuditLoading(true);
    void loadTransactionAudit(id).then(result => {
      if (requestId === requestSequence.current) setAudit(result);
    }).catch(() => {
      if (requestId === requestSequence.current) setAudit(null);
    }).finally(() => {
      if (requestId === requestSequence.current) setAuditLoading(false);
    });
    void Promise.all([loadTags(), loadTransactionTags(id)]).then(([available, linked]) => {
      if (requestId === requestSequence.current) { setTags(available); setSelectedTags(linked); setTagsReady(true); }
    }).catch(() => {
      if (requestId === requestSequence.current) setMessage("Transaction loaded, but tags could not be loaded. Retry.");
    });
    void loadFinanceChoices().then(result => {
      if (requestId === requestSequence.current) { setAccounts(result.accounts ?? []); setCategories(result.categories ?? []); }
    }).catch(() => { /* Edit choices remain unavailable until a retry succeeds. */ });
  }, [id]);
  useEffect(() => { void refresh(); return () => { requestSequence.current++; }; }, [refresh]);
  async function save() {
    if (saving.current || pendingTags.current || !item || item.id !== id || !edit || item.status !== "posted") return;
    const request = pending.current ?? { id: newEditOperationId(), original: item, edit };
    pending.current = request; saving.current = true; setBusy(true); setMessage("");
    try { await updateTransaction(request.original, request.edit, request.id); pending.current = null; setEditing(false); await refresh(); }
    catch (error) {
      const text = error instanceof Error ? error.message : "Update could not be confirmed. Retry the same request.";
      if (error instanceof FinanceActionError) pending.current = null;
      setMessage(text);
    } finally { saving.current = false; setBusy(false); }
  }
  async function addTag() {
    if (saving.current || !tagsReady || pending.current || pendingTags.current || !tagName.trim()) return;
    saving.current = true; setBusy(true);
    try { await createTag(tagName, newEditOperationId()); setTagName(""); setTags(await loadTags()); setMessage(""); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Tag could not be created. Retry."); }
    finally { saving.current = false; setBusy(false); }
  }
  async function saveTags() {
    if (saving.current || pending.current || (!tagsReady && !pendingTags.current) || !item || item.id !== id || item.status !== "posted") return;
    const request = pendingTags.current ?? { id: newEditOperationId(), transactionId: item.id, revision: item.revision, tags: selectedTags };
    pendingTags.current = request; saving.current = true; setBusy(true);
    try { await setTransactionTags(request.transactionId, request.revision, request.tags, request.id); pendingTags.current = null; await refresh(); }
    catch (error) { const text = error instanceof Error ? error.message : "Tag update could not be confirmed. Retry.";
      if (error instanceof FinanceActionError) pendingTags.current = null;
      setMessage(text); }
    finally { saving.current = false; setBusy(false); }
  }
  return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.page}>
    <ActionButton label="Back to history" secondary onPress={() => router.canGoBack() ? router.back() : router.replace("/finance-history")} />
    <AppText accessibilityRole="header" style={styles.title}>Transaction details</AppText>
    {message ? <Card><AppText accessibilityRole="alert" style={styles.error}>{message}</AppText><ActionButton label="Reload" secondary onPress={() => void refresh()} /></Card> : null}
    {loading ? <ActivityIndicator accessibilityLabel="Loading transaction" color={colors.accent} /> : null}
    {item ? <><Card><AppText style={styles.heading}>{item.note || item.kind}</AppText>
      <AppText style={styles.amount}>{formatPaise(BigInt(item.amount_minor))}</AppText>
      <AppText>{item.kind} · {item.status} · {new Date(item.occurred_at).toLocaleString("en-IN")}</AppText>
      <AppText style={styles.muted}>Revision {item.revision}</AppText>
      {item.status === "posted" && (editing ? <View style={styles.form}>
        <AppText>Type</AppText><View style={styles.tags}>{(["expense","income","transfer"] as const).map(kind=><Choice key={kind} label={kind} selected={edit?.kind===kind} onPress={()=>setEdit(current=>current?{...current,kind,destination_account_id:kind==="transfer"?accounts.find(a=>a.id!==current.account_id&&!a.archived_at)?.id??null:null,
          category_id:kind==="transfer"?null:categories.find(c=>c.kind===kind&&!c.archived_at)?.id??null}:current)} />)}</View>
        <AppText>Account</AppText><View style={styles.tags}>{accounts.filter(a=>!a.archived_at||a.id===edit?.account_id).map(a=><Choice key={a.id} label={a.name} selected={edit?.account_id===a.id} onPress={()=>setEdit(current=>current?{...current,account_id:a.id,destination_account_id:current.kind==="transfer"&&current.destination_account_id===a.id?null:current.destination_account_id}:current)}/>)}</View>
        {edit?.kind==="transfer"?<><AppText>Destination</AppText><View style={styles.tags}>{accounts.filter(a=>a.id!==edit.account_id&&(!a.archived_at||a.id===edit.destination_account_id)).map(a=><Choice key={a.id} label={a.name} selected={edit.destination_account_id===a.id} onPress={()=>setEdit(current=>current?{...current,destination_account_id:a.id}:current)}/>)}</View></>
        :<><AppText>Category</AppText><View style={styles.tags}>{categories.filter(c=>c.kind===edit?.kind&&(!c.archived_at||c.id===edit?.category_id)).map(c=><Choice key={c.id} label={c.name} selected={edit?.category_id===c.id} onPress={()=>setEdit(current=>current?{...current,category_id:c.id}:current)}/>)}</View></>}
        <TextInput accessibilityLabel="Edit amount in rupees" style={styles.input} keyboardType="decimal-pad" editable={!busy && !pending.current} value={edit?.amount??""} onChangeText={amount=>setEdit(current=>current?{...current,amount}:current)} />
        <TextInput accessibilityLabel="Edit timestamp ISO 8601" style={styles.input} editable={!busy && !pending.current} value={edit?.occurred_at??""} onChangeText={occurred_at=>setEdit(current=>current?{...current,occurred_at}:current)} />
        <TextInput accessibilityLabel="Edit note" style={styles.input} maxLength={500} editable={!busy && !pending.current} value={edit?.note??""} onChangeText={note=>setEdit(current=>current?{...current,note}:current)} />
        <ActionButton label={busy ? "Saving" : pending.current ? "Retry same update" : "Save changes"} disabled={busy} onPress={() => void save()} />
        {!pending.current && <ActionButton label="Cancel" secondary disabled={busy} onPress={() => setEditing(false)} />}
      </View> : <ActionButton label="Edit transaction" secondary onPress={() => setEditing(true)} />)}
    </Card>
    <Card><AppText style={styles.heading}>Tags</AppText>{!tagsReady && <AppText style={styles.muted}>Tags must load before you can edit them.</AppText>}
      <View style={styles.tags}>{tagsReady && tags.map(tag => <Pressable key={tag.id} accessibilityRole="button"
      accessibilityState={{ selected: selectedTags.includes(tag.id), disabled: busy || !!pendingTags.current || item.status !== "posted" }}
      disabled={busy || !!pendingTags.current || item.status !== "posted"} onPress={() => setSelectedTags(current => current.includes(tag.id) ? current.filter(value => value !== tag.id) : current.length < 10 ? [...current, tag.id] : current)}
      style={[styles.tag, selectedTags.includes(tag.id) && styles.tagActive]}><AppText>{tag.name}</AppText></Pressable>)}</View>
      {item.status === "posted" && <><TextInput accessibilityLabel="New tag name" style={styles.input} maxLength={40} value={tagName} onChangeText={setTagName} editable={!busy} placeholder="New tag" placeholderTextColor={colors.secondaryText} />
        <ActionButton secondary label="Create tag" disabled={busy || !tagsReady || !!pending.current || !!pendingTags.current || !tagName.trim()} onPress={() => void addTag()} />
        <ActionButton label={pendingTags.current ? "Retry same tag update" : "Save tags"} disabled={busy || !!pending.current || (!pendingTags.current && (!tagsReady || selectedTags.length > 10))} onPress={() => void saveTags()} /></>}
    </Card>
    <Card><AppText style={styles.heading}>Audit history</AppText>
      {auditLoading ? <AppText>Loading history.</AppText> : audit === null ? <AppText>History unavailable. Reload to retry.</AppText> : audit.length === 0 ? <AppText>No changes recorded.</AppText>
        : audit.map(entry => <View key={entry.id} style={styles.audit}><AppText>Revision {entry.revision} · {new Date(entry.recorded_at).toLocaleString("en-IN")}</AppText>
          {entry.reason ? <AppText>{entry.reason}</AppText> : null}</View>)}
    </Card>
    {item.status === "posted" && <VoidTransaction transactions={[item]} onSaved={refresh} />}</> : null}
  </ScrollView>;
}
function Choice({label,selected,onPress}:{label:string;selected:boolean;onPress:()=>void}){return <Pressable accessibilityRole="button" accessibilityState={{selected}} onPress={onPress} style={[styles.tag,selected&&styles.tagActive]}><AppText>{label}</AppText></Pressable>}
const styles = StyleSheet.create({
  page: { maxWidth: 800, width: "100%", alignSelf: "center", padding: 20, paddingBottom: 44, gap: 14 },
  title: { fontSize: 27, lineHeight: 36, fontWeight: "700" }, heading: { fontSize: 18, fontWeight: "700" },
  amount: { fontSize: 30, fontWeight: "700", color: colors.text }, muted: { color: colors.secondaryText }, error: { color: colors.error },
  form: { gap: 10 }, input: { minHeight: 48, borderColor: colors.border, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, color: colors.text },
  audit: { paddingVertical: 8, borderBottomColor: colors.border, borderBottomWidth: 1 },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: 8 }, tag: { borderWidth: 1, borderColor: colors.border, borderRadius: 20, padding: 10 }, tagActive: { borderColor: colors.accent },
});
