import assert from "node:assert/strict";
import test from "node:test";
import { reviewWindow, spendingReview } from "../src/features/finance/domain/spendingReview.ts";
const range = reviewWindow("Asia/Kolkata", "2026-12-31T18:30:00Z");
function report(values) {
  return {
    start: range.start,
    end: range.end,
    timezone: range.zone,
    categories: [],
    summary: { expense_minor: String(values.reduce((a, b) => a + BigInt(b), 0n)) },
    months: values.map((v, i) => ({ month: range.months[i], expense_minor: String(v) })),
  };
}
test("review excludes the current month at local midnight and crosses the year boundary", () => {
  assert.equal(range.start, "2026-06-01");
  assert.equal(range.end, "2027-01-01");
  assert.equal(reviewWindow("UTC", "2026-12-31T18:30:00Z").end, "2026-12-01");
});
test("spikes require stable active history, a new high and exact 50 percent increase", () => {
  const check = (values) => spendingReview(report(values), range).elevated;
  const unit = 10000000000000000n;
  assert.ok(check([...Array(6).fill(unit), (unit * 3n) / 2n]));
  assert.ok(!check([...Array(6).fill(unit), (unit * 3n) / 2n - 1n]));
  for (const values of [
    [0, 10, 10, 10, 10, 10, 90],
    [1, 2, 3, 20, 40, 50, 99],
    [10, 10, 10, 10, 10, 15, 15],
  ])
    assert.ok(!check(values));
});
test("incomplete, inconsistent and stale analytics fail closed", () => {
  const r = report([1, 2, 3, 4, 5, 6, 7]);
  for (const patch of [
    { timezone: "UTC" },
    { months: r.months.slice(1) },
    { months: r.months.slice().reverse() },
    { summary: { expense_minor: "29" } },
  ])
    assert.throws(() => spendingReview({ ...r, ...patch }, range));
});
