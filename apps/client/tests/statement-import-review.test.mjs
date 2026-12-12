import test from "node:test";
import assert from "node:assert/strict";
import { buildConfirmEntries, reconcileImportSource, repeatedMovementKeys } from "../src/features/finance/domain/statementImportReview.ts";

const reviewRow = (rowNo, options = {}) => ({
  rowNo, sourceLocator: `csv:0:${rowNo}`, raw: [], bookingDate: options.date ?? "2026-10-02",
  description: options.description ?? "Synthetic merchant", reference: "", side: options.side ?? "debit",
  amountMinor: options.amount ?? "10000", runningBalanceMinor: options.balance ?? null, error: null,
  decision: options.decision ?? "create", categoryId: options.category ?? "category-expense", note: options.note ?? "",
  transactionId: options.transactionId ?? null, expectedRevision: options.revision ?? null,
  distinctAck: options.distinctAck ?? false, transferPairId: options.pair ?? null,
});
const source = (sourceNo, accountId, rows, overrides = {}) => ({
  sourceNo, accountId, format: "csv", sheetIndex: 0, fileSha256: "a".repeat(64), start: "2026-10-01", endExclusive: "2026-10-04",
  mode: "unverified", openingMinor: null, closingMinor: null, acknowledgeUnverified: true, rows, context: null, ...overrides,
});
const ledgerContext = ({ legs = [], open = "50000", close = "50000" } = {}) => ({
  source_no: 1, account_id: "account-a", format: "csv", sheet_index: 0, file_sha256: "a".repeat(64), start: "2026-10-01",
  end_exclusive: "2026-10-04", existing_batch_id: null, opening_balance_minor: "50000", opened_on: "2026-01-01",
  ledger_opening_minor: open, ledger_closing_minor: close, legs,
});

test("confirmed transfer pairing becomes one create with two account legs", () => {
  const pair = "pair-1";
  const sources = [
    source(1, "account-a", [reviewRow(1, { side: "debit", pair, category: null, decision: "transfer" })]),
    source(2, "account-b", [reviewRow(1, { side: "credit", pair, category: null, decision: "transfer" })]),
  ];
  const built = buildConfirmEntries(sources);
  assert.equal(built.entries.length, 1);
  assert.deepEqual(built.entries[0].legs.map(leg => [leg.source_no, leg.side, leg.amount_minor]), [[1, "debit", "10000"], [2, "credit", "10000"]]);
  assert.equal("category_id" in built.entries[0], false);
});

test("linking both account sides records one posted transfer link entry", () => {
  const sources = [
    source(1, "account-a", [reviewRow(1, { decision: "link", category: null, transactionId: "transaction-1", revision: "3" })]),
    source(2, "account-b", [reviewRow(1, { side: "credit", decision: "link", category: null, transactionId: "transaction-1", revision: "3" })]),
  ];
  const built = buildConfirmEntries(sources);
  assert.equal(built.entries.length, 1);
  assert.equal(built.entries[0].action, "link");
  assert.equal(built.entries[0].legs.length, 2);
});

test("running balance derivation reconciles complete statements and blocks known mismatches", () => {
  const rows = [reviewRow(1, { side: "credit", amount: "10000", balance: "60000" }),
    reviewRow(2, { side: "debit", amount: "5000", balance: "55000" })];
  const reviewed = source(1, "account-a", rows, { mode: "verified", openingMinor: null, closingMinor: null, acknowledgeUnverified: false });
  const result = reconcileImportSource(reviewed, ledgerContext({ open: "50000", close: "50000" }));
  assert.equal(result.opening, "50000");
  assert.equal(result.closing, "55000");
  assert.equal(result.reconciled, true);
  const mismatch = reconcileImportSource({ ...reviewed, rows: [rows[0], { ...rows[1], runningBalanceMinor: "56000" }] },
    ledgerContext({ open: "50000", close: "50000" }));
  assert.equal(mismatch.runningBalancesMatch, false);
  assert.equal(mismatch.reconciled, false);
});

test("verified reconciliation requires all posted ledger movements represented exactly once", () => {
  const row = reviewRow(1, { decision: "create", side: "credit", amount: "5000" });
  const ctx = ledgerContext({ legs: [{ id: "existing-transaction", revision: "1", status: "posted", booked_on: "2026-10-02",
    side: "debit", amount_minor: "700", kind: "expense", counterpart_account_id: null, note: "manual" }] });
  const result = reconcileImportSource(source(1, "account-a", [row], { mode: "verified", openingMinor: "50000", closingMinor: "55000",
    acknowledgeUnverified: false }), ctx);
  assert.equal(result.verifiedCoverage, false);
  assert.equal(result.missingPostedRows.length, 1);
  assert.equal(result.reconciled, false);
});

test("same-signature rows are review groups and approved notes are the only statement text sent", () => {
  const first = reviewRow(1, { distinctAck: true, note: "Reviewed note" });
  const second = reviewRow(2, { distinctAck: true, note: "Second note" });
  const reviewed = source(1, "account-a", [first, second]);
  assert.deepEqual([...repeatedMovementKeys([reviewed])], ["1:1", "1:2"]);
  const built = buildConfirmEntries([reviewed]);
  assert.equal(built.entries.length, 2);
  assert.equal(built.entries[0].distinct_ack, true);
  assert.equal(built.entries[0].note, "Reviewed note");
  assert.equal(JSON.stringify(built.entries).includes("Synthetic merchant"), false);
});

test("unverified exclusions are counted and no source may be entirely excluded", () => {
  const rows = [reviewRow(1, { decision: "exclude", error: "invalid amount" }), reviewRow(2, { decision: "create" })];
  const result = buildConfirmEntries([source(1, "account-a", rows)]);
  assert.equal(result.excludedBySource.get(1), 1);
  assert.equal(result.entries.length, 1);
  assert.throws(() => buildConfirmEntries([source(1, "account-a", [rows[0]])]), /at least one included/);
});
