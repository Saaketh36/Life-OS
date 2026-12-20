import test from "node:test";
import assert from "node:assert/strict";
import { budgetAlerts } from "../src/features/dashboard/budgetAlerts.ts";

const now = new Date("2026-12-31T18:29:59Z");
function snapshot(...amounts) {
  return {
    profile: { reporting_timezone: "Asia/Kolkata" },
    as_of: now.toISOString(),
    budgets: amounts.map(spent_minor => ({
      budget_id: spent_minor, category_name: "Test", spent_minor, limit_minor: "1000000000000000000"
    }))
  };
}

test("exact thresholds, severity ordering and repeat evaluation", () => {
  const data = snapshot("799999999999999999", "800000000000000000", "1000000000000000000", "800000000000000000");
  const alerts = budgetAlerts(data, now);
  assert.deepEqual(alerts.map(a => a.threshold), [100, 80]);
  assert.deepEqual(budgetAlerts(data, now), alerts);
});

test("stale monthly alerts expire at reporting midnight and zero limits abstain", () => {
  const data = snapshot("1000000000000000001");
  assert.equal(budgetAlerts(data, now).length, 1);
  assert.deepEqual(budgetAlerts(data, new Date(now.getTime() + 1000)), []);
  data.budgets[0].limit_minor = "0";
  assert.deepEqual(budgetAlerts(data, now), []);
});
