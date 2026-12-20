import test from "node:test";
import assert from "node:assert/strict";
import { fingerprint, readDismissals, updateDismissals } from "../src/features/dashboard/reminderHistory.ts";

test("dismissals isolate owners and event changes, survive reload, and support restore", () => {
  const id = "balance/synthetic-account/-12345";
  const key = fingerprint("owner-a", id);
  assert.notEqual(key, fingerprint("owner-b", id));
  assert.notEqual(key, fingerprint("owner-a", id + "1"));
  const first = updateDismissals([], key, true, 100);
  const raw = JSON.stringify(updateDismissals(first, key, true, 101));
  assert.doesNotMatch(raw, /synthetic-account|owner-a|-12345/);
  const saved = readDismissals(raw, 105);
  assert.deepEqual(saved, [{ key, at: 101 }]);
  assert.deepEqual(updateDismissals(saved, key, false, 110), []);
  assert.deepEqual(readDismissals(raw, 101 + 30 * 86400000), []);
});

test("history is bounded and ignores invalid or future timestamps", () => {
  const now = Date.now();
  let rows = [];
  for (let n = 0; n < 25; n++) rows = updateDismissals(rows, fingerprint("a", n.toString()), true, now);
  assert.equal(rows.length, 20);
  assert.ok(JSON.stringify(rows).length < 2048);
  assert.deepEqual(readDismissals(JSON.stringify(rows), now - 1), []);
  assert.throws(() => readDismissals("{}", now));
});
