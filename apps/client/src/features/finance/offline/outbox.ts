import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { financeAmount, FinanceActionError } from "../data/financeMutation.ts";

export class RetryLater extends Error {
  readonly delay: number;
  constructor(header: string | null, now = Date.now()) {
    super("Finance synchronization is temporarily rate limited.");
    const value = header?.trim() ?? "";
    const milliseconds = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - now;
    this.delay = Number.isFinite(milliseconds) ? Math.max(5000, milliseconds) : 60000;
  }
}

type Value = string | number;
export type Store = {
  runAsync(sql: string, ...values: Value[]): Promise<{ changes: number }>;
  getFirstAsync<T>(sql: string, ...values: Value[]): Promise<T | null>;
  getAllAsync<T>(sql: string, ...values: Value[]): Promise<T[]>;
};
export type Expense = {
  kind: "expense";
  accountId: string;
  categoryId: string;
  amount: string;
  occurredAt: string;
  note: string;
};

type Row = { id: string; payload: string; digest: string; attempts: number };
export type Pending = {
  id: string;
  amount: string;
  occurredAt: string;
  state: "pending" | "attention" | "auth" | "sending" | "throttled";
};
export type Sender = (id: string, expense: Expense) => Promise<unknown>;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const schema = `
  CREATE TABLE IF NOT EXISTS expenses (
    id TEXT PRIMARY KEY NOT NULL, owner TEXT NOT NULL, payload TEXT NOT NULL,
    digest TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
    due INTEGER NOT NULL DEFAULT 0, state TEXT NOT NULL DEFAULT 'pending',
    receipt TEXT
  );
  CREATE TABLE IF NOT EXISTS snapshot (
    owner TEXT PRIMARY KEY NOT NULL, saved INTEGER NOT NULL, data TEXT NOT NULL
  );
  CREATE TRIGGER IF NOT EXISTS invalidate_snapshot AFTER UPDATE OF receipt ON expenses
    WHEN NEW.receipt IS NOT NULL
    BEGIN
      DELETE FROM snapshot WHERE owner=NEW.owner;
    END;
`;

function checksum(owner: string, id: string, payload: string) {
  return bytesToHex(sha256(utf8ToBytes(JSON.stringify([1, owner, id, payload]))));
}

function validate(expense: Expense) {
  if (
    expense.kind !== "expense" ||
    !uuid.test(expense.accountId) ||
    !uuid.test(expense.categoryId) ||
    typeof expense.note !== "string" ||
    typeof expense.amount !== "string" ||
    new Date(expense.occurredAt).toISOString() !== expense.occurredAt
  ) {
    throw new Error("Invalid offline expense.");
  }
  financeAmount(expense.amount);
}

function decode(owner: string, row: Row): Expense {
  if (row.digest !== checksum(owner, row.id, row.payload)) throw new Error("Invalid saved expense.");
  const expense = JSON.parse(row.payload);
  validate(expense);
  return expense;
}

export async function enqueue(db: Store, owner: string, id: string, expense: Expense) {
  if (!uuid.test(owner) || !uuid.test(id)) throw new Error("Invalid expense identity.");
  validate(expense);
  const payload = JSON.stringify(expense);
  const digest = checksum(owner, id, payload);
  const result = await db.runAsync(
    "INSERT INTO expenses(id,owner,payload,digest) VALUES(?,?,?,?) ON CONFLICT(id) DO NOTHING",
    id,
    owner,
    payload,
    digest,
  );
  if (!result.changes) {
    const existing = await db.getFirstAsync<Row>(
      "SELECT digest FROM expenses WHERE id=? AND owner=?",
      id,
      owner,
    );
    if (existing?.digest !== digest) throw new Error("Operation already used for a different expense.");
  }
}

export async function listPending(db: Store, owner: string): Promise<Pending[]> {
  const rows = await db.getAllAsync<Row & { state: Pending["state"] }>(
    "SELECT * FROM expenses WHERE owner=? AND receipt IS NULL ORDER BY rowid",
    owner,
  );
  return rows.map((row) => {
    const expense = decode(owner, row);
    return {
      id: row.id,
      amount: financeAmount(expense.amount),
      occurredAt: expense.occurredAt,
      state: row.state,
    };
  });
}

// A rejected session blocks every queued expense for this owner across restarts.
// Only an explicit sign-in or a manual retry may resume delivery.
export async function resumeAfterSignIn(db: Store, owner: string) {
  return db.runAsync(
    "UPDATE expenses SET state='pending',due=0 WHERE owner=? AND state='auth' AND receipt IS NULL",
    owner,
  );
}

export async function replay(
  db: Store,
  owner: string,
  send: Sender,
  time: number | (() => number) = Date.now,
  force = false,
) {
  const clock = typeof time === "number" ? () => time : time;
  const now = clock();
  const rows = await db.getAllAsync<Row>(
    `SELECT * FROM expenses WHERE owner=? AND receipt IS NULL AND state!='attention'
     AND NOT EXISTS (SELECT 1 FROM expenses WHERE owner=? AND receipt IS NULL
       AND ((state='throttled' AND due>?) OR (state='auth' AND ?=0)))
     AND (due<=? OR (?=1 AND state NOT IN ('sending','throttled'))) ORDER BY rowid LIMIT 10`,
    owner,
    owner,
    now,
    Number(force),
    now,
    Number(force),
  );
  let committed = 0;
  for (const row of rows) {
    const expense = decode(owner, row);
    // A single conditional update leases the row across workers and process restarts.
    const claim = await db.runAsync(
      `UPDATE expenses SET state='sending',attempts=attempts+1,due=?
       WHERE owner=? AND id=? AND attempts=? AND receipt IS NULL AND state!='attention'
       AND NOT EXISTS (SELECT 1 FROM expenses WHERE owner=? AND receipt IS NULL
         AND ((state='throttled' AND due>?) OR (state='auth' AND ?=0)))`,
      clock() + 60000,
      owner,
      row.id,
      row.attempts,
      owner,
      clock(),
      Number(force),
    );
    if (!claim.changes) continue;
    let receipt: string;
    try {
      const reply = (await send(row.id, expense)) as Record<string, unknown>;
      if (
        typeof reply?.transaction_id !== "string" ||
        !uuid.test(reply.transaction_id) ||
        reply.status !== "posted" ||
        reply.amount_minor !== financeAmount(expense.amount)
      ) {
        throw new Error("Unconfirmed expense.");
      }
      receipt = reply.transaction_id;
    } catch (error) {
      const code = error instanceof FinanceActionError ? error.code : "";
      const auth = code.startsWith("28");
      const permanent = code && !auth && !["40P01", "40001"].includes(code);
      const delay =
        error instanceof RetryLater
          ? error.delay
          : Math.min(900000, Math.round(5000 * 2 ** Math.min(row.attempts, 8) * (1 + Math.random())));
      await db.runAsync(
        "UPDATE expenses SET state=?,due=? WHERE owner=? AND id=? AND attempts=? AND receipt IS NULL",
        error instanceof RetryLater ? "throttled" : permanent ? "attention" : auth ? "auth" : "pending",
        clock() + delay,
        owner,
        row.id,
        row.attempts + 1,
      );
      if (auth || error instanceof RetryLater) break;
      continue;
    }
    const updated = await db.runAsync(
      "UPDATE expenses SET receipt=?,state='synced',payload='' WHERE owner=? AND id=? AND receipt IS NULL",
      receipt,
      owner,
      row.id,
    );
    committed += updated.changes;
  }
  return committed;
}
