import { StyleSheet, View } from "react-native";
import { AppText } from "@/shared/components/Primitives";
import { colors } from "@/shared/theme/tokens";
import type { Transaction } from "../data/financeContract";
import { formatPaise } from "../domain/money";

type Props = {
  transaction: Transaction;
  timezone?: string;
  hidden?: boolean;
};

export function ActivityRow({ transaction, timezone, hidden = false }: Props) {
  const { kind, status, note, occurred_at, amount_minor } = transaction;
  const voided = status === "void";
  const sign = voided || kind === "transfer" ? "" : kind === "income" ? "+" : "−";
  const date = new Date(occurred_at).toLocaleDateString("en-IN", {
    timeZone: timezone,
    day: "numeric",
    month: "short",
    year: "numeric",
  });

  return (
    <View style={styles.row}>
      <View style={styles.description}>
        <AppText numberOfLines={2}>{hidden ? "Activity hidden" : note || kind}</AppText>
        {!hidden && (
          <AppText style={styles.detail}>
            {voided ? "Voided · " : ""}
            {date} · {kind}
          </AppText>
        )}
      </View>
      <AppText
        style={[
          styles.amount,
          !hidden && kind === "income" && styles.income,
          !hidden && voided && styles.voided,
        ]}
      >
        {hidden ? "••••" : sign + formatPaise(BigInt(amount_minor))}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
    minHeight: 60,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderColor: colors.border,
  },
  description: { flexGrow: 1, flexBasis: 130, minWidth: 0 },
  detail: { color: colors.secondaryText, fontSize: 13 },
  amount: { maxWidth: "100%", fontVariant: ["tabular-nums"], fontWeight: "600" },
  income: { color: colors.success },
  voided: { color: colors.secondaryText, textDecorationLine: "line-through" },
});
