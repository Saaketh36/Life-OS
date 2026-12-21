import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { router } from "expo-router";
import * as Crypto from "expo-crypto";
import { AuthBoundary } from "@/features/auth/AuthBoundary";
import { FinanceActionError } from "@/features/finance/data/financeMutation";
import { createCategory } from "@/features/finance/data/financeRepository";
import { loadCategories, updateCategory } from "@/features/finance/data/financeCategories";
import type { Category } from "@/features/finance/data/financeContract";
import { AppText, ActionButton, Card } from "@/shared/components/Primitives";
import { colors } from "@/shared/theme/tokens";

export default function CategoriesRoute() { return <AuthBoundary><CategoryManager /></AuthBoundary>; }
function CategoryManager() {
  const [categories, setCategories] = useState<Category[] | null>(null);
  const [selected, setSelected] = useState<Category | null>(null);
  const [name, setName] = useState("");
  const [newName, setNewName] = useState("");
  const [kind, setKind] = useState<Category["kind"]>("expense");
  const [confirm, setConfirm] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef<{ id: string; category: Category; name: string; archive: boolean } | null>(null);
  const refresh = useCallback(async () => {
    setLoading(true); setError("");
    try { const data = await loadCategories(); setCategories(data); setSelected(current => data.find(c => c.id === current?.id) ?? null); }
    catch { setCategories(null); setError("Categories could not be loaded. Retry."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  async function add() {
    if (busy || !newName.trim()) return;
    setBusy(true); setError("");
    try { await createCategory(newName.trim(), kind); setNewName(""); await refresh(); }
    catch (caught) { setError(caught instanceof Error ? caught.message : "Category could not be created."); }
    finally { setBusy(false); }
  }
  async function save(archive: boolean, needsConfirmation = false) {
    if (busy || !selected) return;
    if (needsConfirmation && !confirm && !pending.current) { setConfirm(true); return; }
    const request = pending.current ?? { id: Crypto.randomUUID(), category: selected, name, archive };
    pending.current = request; setBusy(true); setError("");
    try { await updateCategory(request.category, request.name, request.archive, request.id); pending.current = null; setConfirm(false); await refresh(); }
    catch (caught) {
      const message = caught instanceof Error ? caught.message : "Category update could not be confirmed. Retry the same request.";
      if (caught instanceof FinanceActionError) pending.current = null;
      setError(message);
    } finally { setBusy(false); }
  }
  return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.page}>
    <ActionButton label="Back to Finance" secondary onPress={() => router.canGoBack() ? router.back() : router.replace("/finance")} />
    <AppText accessibilityRole="header" style={styles.title}>Categories</AppText>
    {error ? <Card><AppText accessibilityRole="alert" style={styles.error}>{error}</AppText><ActionButton label="Retry loading" secondary onPress={() => void refresh()} /></Card> : null}
    <Card><AppText style={styles.heading}>Add category</AppText><View style={styles.row}>
      {(["expense", "income"] as const).map(choice => <Pressable accessibilityRole="button" accessibilityState={{ selected: kind === choice }} onPress={() => setKind(choice)} key={choice} style={[styles.chip, kind === choice && styles.active]}><AppText>{choice}</AppText></Pressable>)}
    </View><TextInput accessibilityLabel="New category name" style={styles.input} maxLength={60} placeholder="Category name" placeholderTextColor={colors.secondaryText} value={newName} onChangeText={setNewName} />
      <ActionButton label="Create category" disabled={busy || !newName.trim()} onPress={() => void add()} /></Card>
    {loading ? <ActivityIndicator color={colors.accent} /> : categories?.length === 0 ? <Card><AppText>No categories yet.</AppText></Card>
      : categories?.map(category => <Pressable accessibilityRole="button" key={category.id} onPress={() => {
        if (pending.current) return; setSelected(category); setName(category.name); setConfirm(false);
      }}><Card><AppText>{category.name} · {category.kind}{category.archived_at ? " · archived" : ""}</AppText></Card></Pressable>)}
    {selected && <Card><AppText style={styles.heading}>Manage {selected.name}</AppText>
      <AppText style={styles.muted}>Type: {selected.kind} · Revision {selected.revision}</AppText>
      <TextInput accessibilityLabel="Edit category name" style={styles.input} value={name} maxLength={60} editable={!busy && !pending.current} onChangeText={setName} />
      <ActionButton label={busy ? "Saving" : pending.current ? "Retry same update" : "Save name"} disabled={busy} onPress={() => void save(pending.current?.archive ?? !!selected.archived_at)} />
      {selected.archived_at ? <ActionButton label="Restore category" secondary disabled={busy || !!pending.current} onPress={() => void save(false)} />
        : <><ActionButton label={confirm ? "Confirm archive" : "Archive unused category"} secondary disabled={busy || !!pending.current} onPress={() => void save(true, true)} />
          {confirm && <ActionButton label="Cancel" secondary disabled={busy} onPress={() => setConfirm(false)} />}</>}
    </Card>}
  </ScrollView>;
}
const styles = StyleSheet.create({
  page: { maxWidth: 880, alignSelf: "center", width: "100%", padding: 20, paddingBottom: 44, gap: 14 },
  title: { fontSize: 27, lineHeight: 36, fontWeight: "700" }, heading: { fontSize: 17, fontWeight: "700" },
  muted: { color: colors.secondaryText }, error: { color: colors.error },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 }, chip: { minWidth: 48, minHeight: 48, justifyContent: "center", padding: 10, borderRadius: 20, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.elevated },
  active: { borderColor: colors.accent }, input: { minHeight: 48, borderColor: colors.border, borderWidth: 1, borderRadius: 12, color: colors.text, paddingHorizontal: 12 },
});
