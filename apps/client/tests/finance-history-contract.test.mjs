import test from "node:test";
import assert from "node:assert/strict";
import { parseTransactionDetails } from "../src/features/finance/data/financeHistoryContract.ts";

const id = "00000000-0000-4000-8000-000000000001";
function row() { return { id, kind: "transfer", amount_minor: 12500, occurred_at: "2026-11-26T10:00:00+00:00", note: null,
  status: "posted", revision: "2", account_id: id, destination_account_id: id, category_id: null }; }

test("direct PostgREST transaction rows keep account links and exact integer money", () => {
  const [entry] = parseTransactionDetails([row()]);
  assert.equal(entry.amount_minor, "12500");
  assert.equal(entry.revision, 2);
  assert.equal(entry.account_id, id);
  assert.equal(entry.category_id, null);
});

test("history refuses missing account links and unsafe numeric amounts", () => {
  assert.throws(() => parseTransactionDetails([{ ...row(), account_id: null }]), /incomplete/);
  assert.throws(() => parseTransactionDetails([{ ...row(), amount_minor: Number.MAX_SAFE_INTEGER + 1 }]), /incomplete or invalid/);
  assert.deepEqual(parseTransactionDetails([]), []);
});
