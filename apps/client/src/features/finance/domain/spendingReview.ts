import { getReportingPeriod } from "../../../shared/utils/reportingPeriod.ts";
import type { FinanceAnalytics } from "../data/financeAnalyticsContract";

export function reviewWindow(zone: string, asOf: string) {
  const { start: end } = getReportingPeriod(zone, new Date(asOf));
  const cursor = new Date(end + "T00:00:00Z");
  const months = Array.from({ length: 7 }, () => {
    cursor.setUTCMonth(cursor.getUTCMonth() - 1);
    return cursor.toISOString().slice(0, 10);
  }).reverse();
  return { start: months[0], end, zone, months };
}

export function spendingReview(report: FinanceAnalytics, window: ReturnType<typeof reviewWindow>) {
  if (
    report.start !== window.start ||
    report.end !== window.end ||
    report.timezone !== window.zone ||
    report.months.length !== 7 ||
    report.months.some((m, i) => m.month !== window.months[i])
  )
    throw Error("Reporting period changed.");
  const amounts = report.months.map((m) => BigInt(m.expense_minor));
  if (amounts.reduce((a, b) => a + b, 0n) !== BigInt(report.summary.expense_minor))
    throw Error("Monthly totals disagree.");
  const latest = amounts[6];
  const history = amounts.slice(0, 6).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  // Require six active months and a stable middle half before describing a spike.
  const twiceMedian = history[2] + history[3];
  const stable = history[0] > 0n && 4n * (history[4] - history[1]) <= twiceMedian;
  const elevated = stable && 4n * latest >= 3n * twiceMedian && latest > history[5];
  return {
    latest,
    median: stable ? (twiceMedian + 1n) / 2n : null,
    elevated,
    categories: report.categories.slice(0, 3),
  };
}
