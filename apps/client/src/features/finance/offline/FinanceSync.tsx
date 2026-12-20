import { useCallback, useEffect, useState } from "react";
import { AppState, View } from "react-native";
import { useAuthOwner } from "@/features/auth/AuthBoundary";
import { ActionButton, AppText, Card } from "@/shared/components/Primitives";
import { colors } from "@/shared/theme/tokens";
import { formatPaise } from "../domain/money";
import type { Pending } from "./outbox";
import { offlineFinance } from "./service";

export function FinanceSync() {
  const owner = useAuthOwner();
  useEffect(() => {
    if (owner) return offlineFinance?.monitor(owner);
  }, [owner]);
  return null;
}

export function PendingExpenses() {
  const owner = useAuthOwner();
  const [items, setItems] = useState<Pending[]>([]);
  const [failed, setFailed] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const read = useCallback(async () => {
    if (!owner || !offlineFinance) return;
    try {
      setItems(await offlineFinance.pending(owner));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [owner]);

  useEffect(() => {
    if (!owner || !offlineFinance) return;
    void read();
    const unsubscribe = offlineFinance.subscribe(owner, () => void read());
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void read();
    });
    return () => {
      unsubscribe();
      subscription.remove();
    };
  }, [owner, read]);

  if (!owner || !offlineFinance || (!failed && !items.length)) return null;

  async function retry() {
    if (!owner || !offlineFinance || retrying) return;
    setRetrying(true);
    try {
      await offlineFinance.sync(owner, true);
      await read();
    } catch {
      setFailed(true);
    } finally {
      setRetrying(false);
    }
  }

  return (
    <Card>
      <AppText accessibilityRole="header" style={{ fontWeight: "600" }}>
        Expenses on this device
      </AppText>
      {failed && (
        <AppText accessibilityRole="alert">
          Encrypted storage unavailable. Retry before entering another expense.
        </AppText>
      )}
      {!failed && items.length > 0 && (
        <AppText>
          {items.length} unconfirmed ·{" "}
          {formatPaise(items.reduce((sum, item) => sum + BigInt(item.amount), 0n))}
        </AppText>
      )}
      {!failed &&
        items.map((item) => (
          <View key={item.id}>
            <AppText>
              {formatPaise(BigInt(item.amount))} · {new Date(item.occurredAt).toLocaleString("en-IN")}
            </AppText>
            <AppText style={{ color: colors.secondaryText }}>
              {item.state === "attention"
                ? "Server rejected this request. Review transaction history before correcting it."
                : item.state === "auth"
                  ? "Sign in with the same account to resume."
                  : item.state === "sending"
                    ? "Confirming save…"
                    : "Waiting for confirmation"}
            </AppText>
          </View>
        ))}
      <AppText style={{ color: colors.secondaryText }}>
        Check history before adding an expense again. Signing out keeps pending expenses locked to this
        account.
      </AppText>
      <ActionButton
        secondary
        disabled={retrying}
        label={retrying ? "Checking…" : "Retry sync"}
        onPress={() => void retry()}
      />
    </Card>
  );
}
