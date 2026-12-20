import test from "node:test";
import assert from "node:assert/strict";
import { monthlyBars, parseFinanceAnalytics, progressPercent } from "../src/features/finance/data/financeAnalyticsContract.ts";

const snapshot = () => ({
  start: "2026-11-01", end: "2026-12-01", timezone: "Asia/Kolkata",
  summary: { balance_minor: "50000", income_minor: "75000", expense_minor: "25000", net_savings_minor: "50000", timezone: "Asia/Kolkata", as_of: "2026-11-26T10:00:00Z" },
  months: [{ month: "2026-11-01", income_minor: "75000", expense_minor: "25000", savings_minor: "50000" }],
  categories: [{ category_id: "category", name: "Food", spent_minor: "25000" }],
  budgets: [{ id: "budget", period_start: "2026-11-01", category_id: null, category_name: "Overall", limit_minor: "20000", spent_minor: "25000", revision: 2 }],
});
test("analytics accepts exact monetary strings and identifies an over-budget period", () => {
  const result = parseFinanceAnalytics(snapshot());
  assert.equal(progressPercent(result.budgets[0].spent_minor, result.budgets[0].limit_minor), 100);
  assert.equal(BigInt(result.budgets[0].spent_minor) - BigInt(result.budgets[0].limit_minor), 5000n);
  assert.equal(result.months[0].savings_minor, "50000");
});
test("analytics rejects malformed or numeric aggregation fields", () => {
  assert.throws(() => parseFinanceAnalytics({ ...snapshot(), months: [{ ...snapshot().months[0], income_minor: 75000 }] }), /Monthly trend/);
  assert.throws(() => parseFinanceAnalytics({ ...snapshot(), budgets: [{ ...snapshot().budgets[0], spent_minor: null }] }), /Budget history/);
  assert.equal(progressPercent("0", "0"), 0);
});

test("monthly bars compare income and spending across months on one exact scale", () => {
  const [row] = snapshot().months;
  assert.deepEqual(monthlyBars([row]).map(m => [m.incomeWidth, m.expenseWidth]), [[100, 33.33]]);
  const rows = [
    { ...row, income_minor: "500000000000000000", expense_minor: "100000000000000000" },
    { ...row, income_minor: "0", expense_minor: "1000000000000000000" },
  ];
  assert.deepEqual(monthlyBars(rows).map(m => [m.incomeWidth, m.expenseWidth]), [[50, 10], [0, 100]]);
  const [empty] = monthlyBars([{ ...row, income_minor: "0", expense_minor: "0" }]);
  assert.equal(empty.incomeWidth, 0);
  assert.equal(empty.expenseWidth, 0);
  assert.deepEqual(monthlyBars([]), []);
});
