import { useState } from "react";
import { View } from "react-native";
import { ActionButton, AppText, Card } from "@/shared/components/Primitives";
import { colors } from "@/shared/theme/tokens";
import { loadAnalytics } from "../data/financeAnalytics";
import { reviewWindow, spendingReview } from "../domain/spendingReview";
import { formatPaise } from "../domain/money";

export function SpendingReview({ zone, asOf }: { zone: string; asOf: string }) {
  const [result, setResult] = useState<(ReturnType<typeof spendingReview> & { label: string }) | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function load() {
    setBusy(true);
    setFailed(false);
    try {
      const range = reviewWindow(zone, asOf);
      const report = await loadAnalytics(range.start, range.end);
      const label = new Date(range.months[6] + "T00:00:00Z").toLocaleDateString("en-IN", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      });
      setResult({ ...spendingReview(report, range), label });
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  if (!result)
    return (
      <View>
        {failed && (
          <AppText accessibilityRole="alert">
            Spending history unavailable. Refresh Home or try again.
          </AppText>
        )}
        <ActionButton
          secondary
          disabled={busy}
          label={
            busy
              ? "Checking spending..."
              : failed
                ? "Retry spending review"
                : "Review last month's spending"
          }
          onPress={() => void load()}
        />
      </View>
    );
  return (
    <Card>
      <AppText accessibilityRole="header" style={{ fontWeight: "600" }}>
        {result.label} expenses
      </AppText>
      <AppText style={{ fontSize: 22, fontWeight: "600" }}>{formatPaise(result.latest)}</AppText>
      {result.elevated && (
        <AppText>
          Higher than each of the previous six months and at least 50% above their median.
        </AppText>
      )}
      <AppText style={{ color: colors.secondaryText }}>
        {result.median === null
          ? "Comparison needs six months of consistent recorded spending."
          : "Previous six months' median: " + formatPaise(result.median)}
      </AppText>
      {!!result.categories.length && (
        <AppText style={{ fontWeight: "600" }}>Top categories across all seven months</AppText>
      )}
      {result.categories.map((c) => (
        <View
          key={c.category_id}
          style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, justifyContent: "space-between" }}
        >
          <AppText>{c.name}</AppText>
          <AppText>{formatPaise(BigInt(c.spent_minor))}</AppText>
        </View>
      ))}
      <ActionButton secondary label="Close review" onPress={() => setResult(null)} />
    </Card>
  );
}
