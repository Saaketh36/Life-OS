import test from "node:test";
import assert from "node:assert/strict";
import { createDashboardLoader, parseDashboardData, reportingDayChanged } from "../src/features/dashboard/dashboardData.ts";

function validDashboard() {
  return {
    profile: { display_name: "Test", reporting_timezone: "Asia/Kolkata", privacy_mode: false, revision: 1 },
    summary: {
      balance_minor: "120050", income_minor: "50000", expense_minor: "25000",
      net_savings_minor: "25000", timezone: "Asia/Kolkata", as_of: "2026-11-26T10:00:00.000Z",
    },
    budgets: [{ budget_id: "budget-1", category_id: null, category_name: "Overall budget", limit_minor: "100000", spent_minor: "25000", revision: 1 }],
    recent_transactions: [{
      id: "transaction-1", kind: "expense", amount_minor: "25000", occurred_at: "2026-11-26T09:00:00.000Z",
      note: null, status: "posted", revision: 1,
    }],
    as_of: "2026-11-26T10:00:00.000Z",
  };
}

test("validates an authenticated dashboard response before rendering", () => {
  const parsed = parseDashboardData(validDashboard());
  assert.equal(parsed.profile.reporting_timezone, "Asia/Kolkata");
  assert.equal(parsed.summary.balance_minor, "120050");
  assert.equal(parsed.recent_transactions[0].amount_minor, "25000");
});

test("rejects null, incomplete, malformed and unsafe dashboard payloads", () => {
  for (const value of [null, {}, { ...validDashboard(), summary: null }]) {
    assert.throws(() => parseDashboardData(value), /incomplete or invalid/);
  }
  assert.throws(() => parseDashboardData({ ...validDashboard(), summary: { ...validDashboard().summary, balance_minor: null } }), /incomplete or invalid/);
  assert.throws(() => parseDashboardData({ ...validDashboard(), profile: { ...validDashboard().profile, reporting_timezone: "not/a-timezone" } }), /incomplete or invalid/);
  assert.throws(() => parseDashboardData({ ...validDashboard(), budgets: [{ ...validDashboard().budgets[0], limit_minor: "0" }] }), /incomplete or invalid/);
});

test("authenticated dashboard loader computes the profile-local month and renders parsed data", async () => {
  let requestedPeriod;
  const load = createDashboardLoader({
    loadTimezone: async () => ({ data: { reporting_timezone: "Asia/Kolkata" }, error: null }),
    loadSummary: async (period) => { requestedPeriod = period; return { data: validDashboard(), error: null }; },
  }, { now: () => new Date("2026-11-30T20:00:00.000Z") });

  const result = await load();
  assert.deepEqual(requestedPeriod, { start: "2026-12-01", end: "2027-01-01" });
  assert.equal(result.summary.income_minor, "50000");
});

test("failed profile and RPC responses become safe UI errors", async () => {
  const profileFailure = createDashboardLoader({
    loadTimezone: async () => ({ data: null, error: new Error("private backend response") }),
    loadSummary: async () => { throw new Error("must not call RPC"); },
  });
  await assert.rejects(profileFailure(), /Dashboard profile could not be loaded/);

  const rpcFailure = createDashboardLoader({
    loadTimezone: async () => ({ data: { reporting_timezone: "Asia/Kolkata" }, error: null }),
    loadSummary: async () => ({ data: null, error: new Error("private backend response") }),
  });
  await assert.rejects(rpcFailure(), /Dashboard could not be refreshed/);
});

test("delayed Supabase responses end in a bounded retryable error", async () => {
  const load = createDashboardLoader({
    loadTimezone: async () => ({ data: { reporting_timezone: "Asia/Kolkata" }, error: null }),
    loadSummary: () => new Promise(() => {}),
  }, { timeoutMs: 10 });
  await assert.rejects(load(), /Dashboard request timed out/);
});

test("Home date checks follow the reporting zone, including backwards clock corrections", () => {
  const changed = reportingDayChanged("Asia/Kolkata", new Date("2026-12-31T18:00:00Z"));
  assert.equal(changed(new Date("2026-12-31T18:29:59Z")), false);
  assert.equal(changed(new Date("2026-12-31T18:30:00Z")), true);
  assert.equal(changed(new Date("2026-12-30T18:29:59Z")), true);
});

test("reject a period requested before the profile timezone changed", async () => {
  const load = createDashboardLoader({
    loadTimezone: async () => ({ data: { reporting_timezone: "UTC" }, error: null }),
    loadSummary: async () => ({ data: validDashboard(), error: null }),
  });
  await assert.rejects(load(), /timezone changed/);
});
