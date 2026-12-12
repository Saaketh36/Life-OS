import { useRef, useState } from "react";
import { StyleSheet, TextInput, View } from "react-native";
import * as Crypto from "expo-crypto";
import { ActionButton, AppText, Card } from "@/shared/components/Primitives";
import { colors } from "@/shared/theme/tokens";
import { FinanceActionError, voidTransaction, type Transaction } from "../data/financeRepository";
import { formatPaise } from "../domain/money";

type Request = { operationId: string; transactionId: string; revision: number; reason: string };

export function VoidTransaction({ transactions, onSaved }: { transactions: Transaction[]; onSaved: () => Promise<void> }) {
  const [selected, setSelected] = useState<Transaction | null>(null);
  const [reason, setReason] = useState("");
  const [request, setRequest] = useState<Request | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const running = useRef(false);

  async function submit() {
    if (running.current || !selected) return;
    if (!reason.trim() || reason.trim().length > 200) {
      setMessage("Enter a reason of 1 to 200 characters.");
      return;
    }
    const pending = request ?? {
      operationId: Crypto.randomUUID(), transactionId: selected.id,
      revision: selected.revision, reason: reason.trim(),
    };
    running.current = true;
    setBusy(true);
    setRequest(pending);
    setMessage("");
    try {
      await voidTransaction(pending.operationId, pending.transactionId, pending.revision, pending.reason);
      setRequest(null);
      setSelected(null);
      setReason("");
      setMessage("Transaction voided. Its audit history is retained.");
      await onSaved();
    } catch (error) {
      if (error instanceof FinanceActionError) setRequest(null);
      setMessage(error instanceof Error ? error.message : "Could not confirm the result. Retry this request.");
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  return <Card>
    <AppText style={styles.heading}>Correct a record</AppText>
    <AppText>Voiding removes a transaction from totals and keeps its history.</AppText>
    {selected ? <View style={styles.form}>
      <AppText>{selected.note || selected.kind} · {formatPaise(BigInt(selected.amount_minor))}</AppText>
      <TextInput value={reason} onChangeText={setReason} editable={!request && !busy}
        accessibilityLabel="Reason for voiding" maxLength={200} placeholder="Reason for voiding"
        placeholderTextColor={colors.secondaryText} style={styles.input} />
      <ActionButton disabled={busy} label={busy ? "Saving…" : request ? "Retry this void" : "Confirm void"} onPress={() => void submit()} />
      {!request && <ActionButton disabled={busy} secondary label="Cancel" onPress={() => { setSelected(null); setReason(""); setMessage(""); }} />}
    </View> : transactions.filter(t => t.status === "posted").map(t =>
      <ActionButton key={t.id} secondary label={`Void ${t.note || t.kind} · ${formatPaise(BigInt(t.amount_minor))}`}
        onPress={() => { setSelected(t); setMessage(""); }} />)}
    {!!message && <AppText accessibilityRole="alert">{message}</AppText>}
  </Card>;
}

const styles = StyleSheet.create({
  heading: { fontSize: 17, fontWeight: "700" }, form: { gap: 10 },
  input: { minHeight: 48, color: colors.text, borderColor: colors.border, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12 },
});
