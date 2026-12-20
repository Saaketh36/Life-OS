import test from "node:test";
import assert from "node:assert/strict";
import { deviceCalendarDate, expiryLabel, vaultRenewals } from "../src/features/vault/domain/vaultRenewals.ts";

function entry(expiryDate) {
  return { metadata: { expiryDate } };
}

test("renewals use local calendar dates and order upcoming items ahead of expired ones", () => {
  const items = ["2026-12-30", null, "2027-02-01", "2027-01-02", "2027-01-31", "2026-12-31",
    "2027-01-01", "2027-02-29"].map(entry);
  const before = structuredClone(items);
  const now = new Date(2027, 0, 1, 0, 1);
  assert.equal(deviceCalendarDate(now), "2027-01-01");
  const reminders = vaultRenewals(items, deviceCalendarDate(now));
  assert.deepEqual(reminders.map(r => expiryLabel(r.days)), [
    "Expires today", "Expires tomorrow", "Expires in 30 days", "Expired yesterday", "Expired 2 days ago",
  ]);
  assert.equal(reminders[0].item, items[6]);
  assert.deepEqual(items, before);
  assert.deepEqual(vaultRenewals(items, "invalid"), []);
});

test("renewals refresh at midnight, across leap days and daylight saving boundaries", () => {
  const items = [entry("2028-02-29"), entry("2028-03-30")];
  assert.deepEqual(vaultRenewals(items, "2028-02-28").map(r => r.days), [1]);
  assert.deepEqual(vaultRenewals(items, "2028-02-29").map(r => r.days), [0, 30]);
  assert.deepEqual(vaultRenewals(items, "2028-03-01").map(r => r.days), [29, -1]);
  assert.equal(vaultRenewals([entry("2026-03-09")], "2026-03-07")[0].days, 2);
});
