import test from "node:test";
import assert from "node:assert/strict";
import { parseAccountBalances } from "../src/features/finance/data/financeAccountsContract.ts";

test("account balance response preserves archived accounts and exact signed amounts", () => {
  const rows = parseAccountBalances([{ id: "a", name: "Wallet", kind: "wallet", opened_on: "2026-01-01",
    archived_at: "2026-11-01T10:00:00Z", revision: "3", balance_minor: "-1250" }]);
  assert.equal(rows[0].balance_minor, "-1250");
  assert.equal(rows[0].revision, 3);
  assert.ok(rows[0].archived_at);
});
test("account balance contract rejects unsafe numeric fields", () => {
  assert.throws(() => parseAccountBalances([{ id: "a", name: "Wallet", kind: "wallet", opened_on: "2026-01-01",
    archived_at: null, revision: 1, balance_minor: Number.MAX_SAFE_INTEGER + 1 }]), /invalid/);
});
