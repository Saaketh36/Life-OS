import test from "node:test";
import assert from "node:assert/strict";
import { balanceAlerts, goalAlerts, paymentAlerts } from "../src/features/dashboard/financeAlerts.ts";

test("payment windows use local calendar days across DST and exclude inactive or inbound items", () => {
  const item = { id: "one", active: true, kind: "expense", amount_minor: "12500", next_due_on: "2026-03-07" };
  const rows = [item, item, { ...item, next_due_on: "2026-03-06" },
    { ...item, next_due_on: "2026-03-14" }, { ...item, next_due_on: "2026-03-15" },
    { ...item, id: "two", active: false }, { ...item, id: "three", kind: "transfer" },
    { ...item, id: "four", kind: "income" }];
  const alerts = paymentAlerts(rows, "America/New_York", new Date("2026-03-08T03:00:00Z"));
  assert.deepEqual(alerts.map(alert => alert.days), [-1, 0, 7]);
});

test("goal reminders retain only the highest achieved milestone for each active target", () => {
  const goal = { id: "a", name: "Savings", target_minor: "1000000000000000000", contributions: "749999999999999999" };
  const rows = [goal, goal, { ...goal, id: "b", contributions: "1000000000000000001" },
    { ...goal, id: "c", archived_at: "2026-01-01" }, { ...goal, id: "d", contributions: "1" }];
  assert.deepEqual(goalAlerts(rows).map(alert => alert.milestone), [100, 50]);
});

test("only active accounts at zero or below trigger balance reminders", () => {
  const accounts = ["0", "-9007199254740993", "1", "-9007199254740992"].map((balance_minor, id) => ({
    id: String(id), balance_minor, archived_at: null,
  }));
  accounts.push({ ...accounts[0], id: "closed", archived_at: "2026-01-01" });
  assert.deepEqual(balanceAlerts(accounts).map(row => row.amount), ["-9007199254740993", "-9007199254740992", "0"]);
});
