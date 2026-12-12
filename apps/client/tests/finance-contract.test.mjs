import test from "node:test";
import assert from "node:assert/strict";
import { parseFinanceSnapshot, parseFinanceSection, FinanceContractError } from "../src/features/finance/data/financeContract.ts";

function validSnapshot() {
  return {
    summary: {
      balance_minor: "50000", income_minor: "75000", expense_minor: "25000", net_savings_minor: "50000",
      timezone: "Asia/Kolkata", as_of: "2026-11-26T10:00:00.000Z",
    },
    accounts: [], categories: [], transactions: [], budgets: [],
  };
}

test("accepts empty finance collections and validated summary data", () => {
  assert.deepEqual(parseFinanceSnapshot(validSnapshot()).accounts, []);
});

test("rejects null collections, malformed RPC values and invalid transaction rows", () => {
  assert.throws(() => parseFinanceSnapshot(null), /incomplete or invalid/);
  assert.throws(() => parseFinanceSnapshot({ ...validSnapshot(), summary: { ...validSnapshot().summary, balance_minor: null } }), /incomplete or invalid/);
  assert.throws(() => parseFinanceSnapshot({ ...validSnapshot(), transactions: [{ id: "x", amount_minor: "not-a-number" }] }), /incomplete or invalid/);
});

test("normalizes PostgREST bigint numbers from existing transactions and budgets without losing revisions", () => {
  const payload = validSnapshot();
  payload.accounts = [{ id: "account", name: "Bank", kind: "bank", opened_on: "2026-11-01", archived_at: null }];
  payload.categories = [{ id: "category", name: "Food", kind: "expense", archived_at: "2026-11-20T08:00:00+00:00", revision: "2" }];
  payload.transactions = [{ id: "transaction", kind: "expense", amount_minor: 12500, occurred_at: "2026-11-26T10:00:00+00:00", note: null, status: "posted", revision: "2" }];
  payload.budgets = [{ id: "budget", category_id: null, limit_minor: 200000, period_start: "2026-11-01", revision: 3 }];
  const result = parseFinanceSnapshot(payload);
  assert.equal(result.transactions[0].amount_minor, "12500");
  assert.equal(result.transactions[0].revision, 2);
  assert.equal(result.budgets[0].limit_minor, "200000");
  assert.equal(result.budgets[0].revision, 3);
  assert.equal(result.accounts[0].archived_at, null);
  assert.equal(result.categories[0].revision, 2);
});

test("category rows require valid optimistic revisions", () => {
  const row = { id: "category", name: "Food", kind: "expense", archived_at: null };
  assert.throws(() => parseFinanceSection("categories", [row]), /incomplete or invalid/);
  assert.equal(parseFinanceSection("categories", [{ ...row, revision: "3" }])[0].revision, 3);
});

test("identifies a failing field and allows other finance sections to be used", () => {
  assert.throws(() => parseFinanceSection("transactions", [{ id: "x", kind: "expense", amount_minor: Number.MAX_SAFE_INTEGER + 1, occurred_at: "2026-11-26T10:00:00Z", note: null, status: "posted", revision: 1 }]),
    (error) => error instanceof FinanceContractError && error.operation === "transactions" && error.field === "amount_minor");
  assert.deepEqual(parseFinanceSection("accounts", []), []);
  assert.equal(parseFinanceSection("summary", validSnapshot().summary).balance_minor, "50000");
});
