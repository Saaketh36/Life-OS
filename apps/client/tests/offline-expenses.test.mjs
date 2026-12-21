import { createSyncQueue } from "../src/features/finance/offline/syncQueue.ts";
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import test from "node:test";
import assert from "node:assert/strict";
import {
  schema,
  enqueue,
  listPending,
  resumeAfterSignIn,
  replay,
  RetryLater,
} from "../src/features/finance/offline/outbox.ts";
import { FinanceActionError } from "../src/features/finance/data/financeMutation.ts";

const owner = randomUUID();
const other = randomUUID();
const expense = {
  kind: "expense",
  accountId: randomUUID(),
  categoryId: randomUUID(),
  amount: "123.45",
  occurredAt: new Date().toISOString(),
  note: "Synthetic purchase",
};
const receipt = { transaction_id: randomUUID(), status: "posted", amount_minor: "12345" };

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), "lifeos-outbox-"));
  const path = join(directory, "test.db");
  let database = new DatabaseSync(path);
  database.exec(schema);
  t.after(() => {
    database.close();
    rmSync(directory, { recursive: true });
  });
  return {
    runAsync: async (sql, ...params) => database.prepare(sql).run(...params),
    getFirstAsync: async (sql, ...params) => database.prepare(sql).get(...params),
    getAllAsync: async (sql, ...params) => database.prepare(sql).all(...params),
    restart() {
      database.close();
      database = new DatabaseSync(path);
    },
  };
}

test("restart and response loss reuse the same key and payload, with one server effect", async (t) => {
  const db = fixture(t);
  const id = randomUUID();
  await enqueue(db, owner, id, expense);
  await enqueue(db, owner, id, expense);
  await assert.rejects(enqueue(db, owner, id, { ...expense, amount: "0.01" }));
  assert.deepEqual(await listPending(db, other), []);
  assert.equal(await replay(db, other, () => assert.fail()), 0);
  db.restart();
  const ledger = new Map();
  let calls = 0;
  const send = async (key, payload) => {
    calls++;
    assert.deepEqual(payload, expense);
    if (!ledger.has(key)) {
      ledger.set(key, receipt);
      throw Error("Response lost");
    }
    return ledger.get(key);
  };
  assert.equal(await replay(db, owner, send, 100), 0);
  assert.equal(await replay(db, owner, send, 101), 0);
  db.restart();
  assert.equal(await replay(db, owner, send, 20000), 1);
  assert.equal(ledger.size, 1);
  assert.equal(calls, 2);
  assert.deepEqual(await listPending(db, owner), []);
  await enqueue(db, owner, id, expense);
  assert.equal(await replay(db, owner, send), 0);
  assert.equal((await db.getFirstAsync("SELECT payload FROM expenses")).payload, "");
});

test("two workers claim once and a crash after commit leaves a recoverable lease", async (t) => {
  const db = fixture(t);
  await enqueue(db, owner, randomUUID(), expense);
  let sends = 0;
  const send = async () => {
    sends++;
    return receipt;
  };
  const failedAck = {
    ...db,
    runAsync: async (sql, ...values) => {
      if (sql.includes("SET receipt=")) throw Error("disk full");
      return db.runAsync(sql, ...values);
    },
  };
  await assert.rejects(replay(failedAck, owner, send, 100), /disk full/);
  db.restart();
  assert.equal(await replay(db, owner, send, 200, true), 0);
  const counts = await Promise.all([replay(db, owner, send, 60101), replay(db, owner, send, 60101)]);
  assert.equal(counts[0] + counts[1], 1);
  assert.equal(sends, 2);
});

test("auth interruption stops the batch, permanent failures remain visible and invalid receipts retry", async (t) => {
  const db = fixture(t);
  const ids = [randomUUID(), randomUUID(), randomUUID()];
  for (const id of ids) await enqueue(db, owner, id, expense);
  await replay(db, owner, async () => {
    throw new FinanceActionError("28000", "expired");
  });
  assert.deepEqual(
    (await listPending(db, owner)).map((row) => row.state),
    ["auth", "pending", "pending"],
  );
  await replay(
    db,
    owner,
    async (id) => {
      if (id === ids[0]) throw new FinanceActionError("22023", "archived");
      if (id === ids[1]) return { ...receipt, amount_minor: "1" };
      return receipt;
    },
    Date.now(),
    true,
  );
  assert.deepEqual(
    (await listPending(db, owner)).map((row) => row.state),
    ["attention", "pending"],
  );
  assert.equal(
    await replay(
      db,
      owner,
      async (id) => {
        assert.equal(id, ids[1]);
        return receipt;
      },
      Date.now(),
      true,
    ),
    1,
  );
});

test("unsupported kinds, malformed paise and changed stored payloads never reach the sender", async (t) => {
  const db = fixture(t);
  for (const invalid of [
    { kind: "transfer" },
    { kind: "income" },
    { amount: "0.001" },
    { categoryId: "" },
  ]) {
    await assert.rejects(enqueue(db, owner, randomUUID(), { ...expense, ...invalid }));
  }
  await enqueue(db, owner, randomUUID(), expense);
  await db.runAsync("UPDATE expenses SET payload='{}'");
  await assert.rejects(
    replay(db, owner, () => assert.fail()),
    /Invalid saved expense/,
  );
});

test("receipt invalidation is atomic and preserves other owners' cached snapshots", async (t) => {
  const db = fixture(t);
  for (const id of [owner, other]) await db.runAsync("INSERT INTO snapshot VALUES(?,?,?)", id, 1, "{}");
  await enqueue(db, owner, randomUUID(), expense);
  await replay(db, owner, async () => null, 1);
  assert.equal((await db.getAllAsync("SELECT owner FROM snapshot")).length, 2);
  await replay(db, owner, async () => receipt, 20000);
  assert.deepEqual(
    (await db.getAllAsync("SELECT owner FROM snapshot")).map((row) => row.owner),
    [other],
  );
});

test("rate limiting delays replay even on manual retry and accepts HTTP dates", async (t) => {
  const db = fixture(t);
  await enqueue(db, owner, randomUUID(), expense);
  await replay(
    db,
    owner,
    async () => {
      throw new RetryLater("120");
    },
    500,
  );
  assert.equal(await replay(db, owner, () => assert.fail(), 100000, true), 0);
  assert.equal(await replay(db, owner, async () => receipt, 120500), 1);
  assert.equal(new RetryLater(new Date(90000).toUTCString(), 1000).delay, 89000);
});

test("a slow rate-limited response pauses all owner retries from receipt time", async (t) => {
  const db = fixture(t);
  for (let i = 0; i < 2; i++) await enqueue(db, owner, randomUUID(), expense);
  await enqueue(db, other, randomUUID(), expense);
  let now = 1;
  await replay(
    db,
    owner,
    async () => {
      now = 90000;
      throw new RetryLater("45");
    },
    () => now,
  );
  db.restart();
  assert.equal(await replay(db, owner, async () => receipt, 134999, true), 0);
  assert.equal(await replay(db, other, async () => receipt, 134999), 1);
  assert.equal(await replay(db, owner, async () => receipt, 135000), 2);
});

test("expired login pauses later expenses across restart until the same owner signs in", async (t) => {
  const db = fixture(t);
  const ids = [randomUUID(), randomUUID()];
  for (const id of ids) await enqueue(db, owner, id, expense);
  await replay(
    db,
    owner,
    async () => {
      throw new FinanceActionError("28000", "expired");
    },
    1,
  );
  db.restart();
  await resumeAfterSignIn(db, other);
  const sent = [];
  const send = async (id) => {
    sent.push(id);
    return receipt;
  };
  assert.equal(await replay(db, owner, send, 10000000), 0);
  assert.deepEqual(sent, []);
  assert.equal((await resumeAfterSignIn(db, owner)).changes, 1);
  assert.equal(await replay(db, owner, send, 10000001), 2);
  assert.deepEqual(sent, ids);
});

test("a worker with stale results honors another worker's pause before claiming any row", async (t) => {
  for (const failure of [new RetryLater("60"), new FinanceActionError("28000", "expired")]) {
    const db = fixture(t);
    for (let i = 0; i < 2; i++) await enqueue(db, owner, randomUUID(), expense);
    let attempts = 0;
    const delayed = {
      ...db,
      async getAllAsync(...args) {
        const selected = await db.getAllAsync(...args);
        await replay(
          db,
          owner,
          async () => {
            attempts++;
            throw failure;
          },
          1,
        );
        return selected;
      },
    };
    const committed = await replay(
      delayed,
      owner,
      async () => {
        attempts++;
        return receipt;
      },
      2,
    );
    assert.equal(attempts, 1);
    assert.equal(committed, 0);
    assert.equal((await listPending(db, owner)).length, 2);
  }
});

test("a second expense saved during replay is sent in one follow-up batch", async t => {
  const db = fixture(t);
  const first = randomUUID(), second = randomUUID();
  await enqueue(db, owner, first, expense);
  const started = Promise.withResolvers(), release = Promise.withResolvers();
  const sent = [], passes = [];
  const sync = createSyncQueue(async (who, force) => {
    passes.push([who, force]);
    await replay(db, who, async id => {
      sent.push(id);
      if (id === first) {
        started.resolve();
        await release.promise;
      }
      return { ...receipt, transaction_id: randomUUID() };
    }, 100, force);
  });
  const initial = sync(owner);
  await started.promise;
  await enqueue(db, owner, second, expense);
  const followUp = sync(owner);
  assert.equal(sync(owner), followUp);
  assert.equal(sync(owner, true), followUp);
  assert.deepEqual(sent, [first]);
  release.resolve();
  await Promise.all([initial, followUp]);
  assert.deepEqual(passes, [[owner, false], [owner, true]]);
  assert.deepEqual(sent, [first, second]);
  assert.deepEqual(await listPending(db, owner), []);
});

test("manual retry after a local read failure cannot force another owner's batch", async () => {
  const passes = [];
  const gate = Promise.withResolvers();
  const sync = createSyncQueue(async (who, force) => {
    passes.push([who, force]);
    if (passes.length === 1) await gate.promise;
  });
  const initial = sync(owner);
  await Promise.resolve();
  const retry = sync(owner, true);
  await sync(other);
  assert.deepEqual(passes, [[owner, false], [other, false]]);
  gate.reject(new Error("Storage unavailable"));
  await assert.rejects(initial, /Storage unavailable/);
  await retry;
  await sync(owner);
  assert.deepEqual(passes.slice(2), [[owner, true], [owner, false]]);
});

test("queued manual retry respects an owner throttle reported during replay", async t => {
  const db = fixture(t);
  await enqueue(db, owner, randomUUID(), expense);
  let attempts = 0;
  const sync = createSyncQueue(async (who, force) => {
    await replay(db, who, async () => {
      attempts++;
      throw new RetryLater("120");
    }, 1_000, force);
  });
  const initial = sync(owner);
  await Promise.resolve();
  await Promise.all([initial, sync(owner, true)]);
  assert.equal(attempts, 1);
  assert.equal((await listPending(db, owner))[0].state, "throttled");
});

test("SQLite full rejects only the unsaved expense and permits a safe retry after restart", async (t) => {
  const db = fixture(t);
  const { page_count } = await db.getFirstAsync("PRAGMA page_count");
  await db.getFirstAsync("PRAGMA max_page_count=" + page_count);
  const saved = [];
  let rejected;
  for (let i = 0; i < 100; i++) {
    const id = randomUUID();
    try {
      await enqueue(db, owner, id, expense);
      saved.push(id);
    } catch (error) {
      assert.equal(error.errcode, 13); // SQLITE_FULL
      rejected = id;
      break;
    }
  }
  assert.ok(rejected && saved.length);
  const ids = async () => (await listPending(db, owner)).map((row) => row.id);
  assert.deepEqual(await ids(), saved);
  db.restart();
  assert.deepEqual(await ids(), saved);
  await enqueue(db, owner, rejected, expense);
  await enqueue(db, owner, rejected, expense);
  assert.deepEqual(await ids(), [...saved, rejected]);
});

test("failed snapshot invalidation rolls back the receipt and replays one ledger effect", async (t) => {
  const db = fixture(t);
  const id = randomUUID();
  await enqueue(db, owner, id, expense);
  for (const key of [owner, other]) await db.runAsync("INSERT INTO snapshot VALUES(?,?,?)", key, 1, "{}");
  await db.runAsync(
    "CREATE TEMP TRIGGER fail_delete BEFORE DELETE ON snapshot BEGIN SELECT RAISE(ABORT,'snapshot unavailable'); END",
  );
  const ledger = new Map();
  const send = async (key, payload) => {
    assert.deepEqual(payload, expense);
    if (!ledger.has(key)) ledger.set(key, receipt);
    return ledger.get(key);
  };
  await assert.rejects(replay(db, owner, send, 100), /snapshot unavailable/);
  assert.equal(ledger.has(id), true);
  db.restart();
  const row = () => db.getFirstAsync("SELECT receipt, payload FROM expenses WHERE id=?", id);
  assert.deepEqual({ ...(await row()) }, { receipt: null, payload: JSON.stringify(expense) });
  assert.equal((await db.getAllAsync("SELECT owner FROM snapshot")).length, 2);
  assert.equal(await replay(db, owner, () => assert.fail(), 101, true), 0);
  assert.equal(await replay(db, owner, send, 60101), 1);
  assert.equal(ledger.size, 1);
  assert.deepEqual({ ...(await row()) }, { receipt: receipt.transaction_id, payload: "" });
  assert.deepEqual((await db.getAllAsync("SELECT owner FROM snapshot")).map((r) => r.owner), [other]);
});

test("account switch across restarts syncs only the active owner and retains suspended work", async t => {
  const db = fixture(t);
  const first = randomUUID(), second = randomUUID();
  const secondExpense = { ...expense, accountId: randomUUID(), categoryId: randomUUID(), note: "Second fixture" };
  await enqueue(db, owner, first, expense);
  await replay(db, owner, async () => { throw new FinanceActionError("28000", "expired"); }, 1);
  db.restart();
  await enqueue(db, other, second, secondExpense);
  assert.deepEqual((await listPending(db, other)).map(row => row.id), [second]);
  await resumeAfterSignIn(db, other);
  const sent = [];
  const send = async (id, payload) => {
    sent.push([id, payload.note]);
    return { ...receipt, transaction_id: randomUUID() };
  };
  assert.equal(await replay(db, other, send, 20000), 1);
  assert.equal(await replay(db, owner, send, 20001), 0);
  assert.deepEqual(sent, [[second, secondExpense.note]]);
  db.restart();
  assert.deepEqual(await listPending(db, other), []);
  assert.deepEqual((await listPending(db, owner)).map(row => row.id), [first]);
  assert.equal((await resumeAfterSignIn(db, owner)).changes, 1);
  assert.equal(await replay(db, owner, send, 30000), 1);
  db.restart();
  for (const id of [owner, other]) {
    assert.deepEqual(await listPending(db, id), []);
    assert.equal(await replay(db, id, send, 40000), 0);
  }
  assert.deepEqual(sent, [[second, secondExpense.note], [first, expense.note]]);
});
