import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  schema,
  enqueue,
  listPending,
  replay,
} from "../../apps/client/src/features/finance/offline/outbox.ts";
import { financeAmount } from "../../apps/client/src/features/finance/data/financeMutation.ts";

const [psql, database] = process.argv.slice(2);
// Only the original isolated fixture or its exact 011 rehearsal copy.
assert.match(database, /^lifeos_advanced_\d{14}(?:_restore011)?$/);
const owner = "10000000-0000-4000-8000-000000000001";
const other = "10000000-0000-4000-8000-000000000002";
function sql(user, statement, values = {}) {
  // Match run_local_finance.ps1. Never accept a remote host, URL or credentials.
  const args = [
    "-X",
    "-w",
    "-qAt",
    "-h",
    "127.0.0.1",
    "-p",
    "55432",
    "-U",
    "postgres",
    "-d",
    database,
    "-v",
    "ON_ERROR_STOP=1",
    "-v",
    "uid=" + user,
  ];
  for (const [key, value] of Object.entries(values)) args.push("-v", key + "=" + value);
  return execFileSync(psql, args, {
    input: "set role authenticated; set request.jwt.claim.sub = :'uid';\n" + statement + ";\n",
    encoding: "utf8",
    timeout: 15000,
  }).trim();
}
const accountId = sql(
  owner,
  "select id from public.finance_accounts where archived_at is null order by opened_on limit 1",
);
const categoryId = sql(
  owner,
  "select id from public.finance_categories where kind='expense' and archived_at is null limit 1",
);
const operation = randomUUID();
const expense = {
  accountId,
  categoryId,
  kind: "expense",
  note: "Synthetic " + operation,
  amount: "123.45",
  occurredAt: new Date().toISOString(),
};
const directory = mkdtempSync(join(tmpdir(), "lifeos-integration-"));
const file = join(directory, "queue.db");
let sqlite = new DatabaseSync(file);
try {
  sqlite.exec(schema);
  const store = {
    runAsync: async (statement, ...args) => sqlite.prepare(statement).run(...args),
    getFirstAsync: async (statement, ...args) => sqlite.prepare(statement).get(...args),
    getAllAsync: async (statement, ...args) => sqlite.prepare(statement).all(...args),
  };
  const receipts = [];
  async function post(id, input) {
    assert.equal(id, operation);
    assert.deepEqual(input, expense);
    const result = JSON.parse(
      sql(
        owner,
        "select public.create_finance_transaction(:'id','expense',:'amount'::bigint,:'accountId',null,:'categoryId',:'occurredAt'::timestamptz,:'note')",
        { ...input, id, amount: financeAmount(input.amount) },
      ),
    );
    receipts.push(result);
    if (receipts.length === 1) throw Error("Simulated response loss after commit");
    return result;
  }
  await enqueue(store, owner, operation, expense);
  assert.equal(await replay(store, owner, post, 1), 0);
  assert.equal(receipts.length, 1);
  assert.equal(receipts[0].replayed, false);
  sqlite.close();
  sqlite = new DatabaseSync(file);
  assert.equal((await listPending(store, owner)).length, 1);
  assert.equal(await replay(store, other, post, 20000), 0);
  assert.equal(await replay(store, owner, post, 20000), 1);
  assert.equal(receipts.length, 2);
  assert.equal(receipts[1].replayed, true);
  assert.equal(receipts[1].transaction_id, receipts[0].transaction_id);
  assert.deepEqual(await listPending(store, owner), []);
  const count =
    "select count(*) from public.finance_transactions where note=:'note' and amount_minor=12345";
  assert.equal(sql(owner, count, { note: expense.note }), "1");
  assert.equal(sql(other, count, { note: expense.note }), "0");
  console.log(
    "SQLite restart and PostgreSQL replay passed. Two deliveries, one posting, no cross-owner visibility.",
  );
} finally {
  sqlite.close();
  rmSync(directory, { recursive: true, force: true });
}
