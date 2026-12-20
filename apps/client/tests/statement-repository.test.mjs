import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { withRequestDeadline } from "../src/shared/utils/withRequestDeadline.ts";

const owner = "10000000-0000-4000-8000-000000000001";
const batch = "20000000-0000-4000-8000-000000000002";
const operation = "30000000-0000-4000-8000-000000000003";
const receipt = {
  batch_id: batch,
  state: "committed",
  created_count: 1,
  linked_count: 0,
  excluded_count: 0,
  replayed: false,
};
const request = { version: 1, entries: [{ note: "never persist this" }] };
const source = readFileSync(
  new URL("../src/features/finance/data/statementImportRepository.ts", import.meta.url),
  "utf8",
);
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});

function fixture(rpc, initial = null) {
  let stored = initial;
  const modules = {
    "expo-secure-store": {
      getItemAsync: async () => stored,
      setItemAsync: async (_, value) => {
        stored = value;
      },
      deleteItemAsync: async () => {
        stored = null;
      },
    },
    "react-native": { Platform: { OS: "android" } },
    "@/shared/utils/withRequestDeadline": { withRequestDeadline },
    "@/infrastructure/supabase/client": {
      supabase: {
        auth: { getSession: async () => ({ data: { session: { user: { id: owner } } } }) },
        rpc,
      },
    },
  };
  const api = {};
  new Function("require", "exports", outputText)((name) => modules[name], api);
  return api;
}
const success = (data) => ({ data, error: null });
test("normal Supabase envelopes allow history, detail and confirmation", async () => {
  const api = fixture(async (name) =>
    success(name.startsWith("list") ? [{ ...receipt, sources: [] }] : { ...receipt, rows: [] }),
  );
  assert.equal((await api.listFinanceImportBatches(owner)).length, 1);
  assert.equal((await api.getFinanceImportBatch(owner, batch)).batch_id, batch);
  assert.equal((await api.confirmFinanceImport(owner, batch, request)).state, "committed");
  assert.equal(await api.loadPendingImport(owner), null);
});
test("lost response preserves only identifiers and exact replay resolves it", async () => {
  const calls = [];
  const api = fixture(async (_, args) => {
    calls.push(args);
    if (calls.length === 1) throw Error("private transport details");
    return success({ ...receipt, replayed: true });
  });
  await assert.rejects(api.confirmFinanceImport(owner, batch, request), {
    uncertain: true,
    code: "UNKNOWN_OUTCOME",
  });
  assert.deepEqual(await api.loadPendingImport(owner), {
    owner,
    command: "confirm",
    operationId: batch,
    batchId: batch,
  });
  await api.confirmFinanceImport(owner, batch, request);
  assert.deepEqual(calls[0], calls[1]);
  assert.equal(await api.loadPendingImport(owner), null);
});
test("wrong batch cannot resolve a pending import or a status lookup", async () => {
  const api = fixture(async () => success({ ...receipt, batch_id: operation, rows: [] }));
  await assert.rejects(api.confirmFinanceImport(owner, batch, request), { uncertain: true });
  await assert.rejects(api.getFinanceImportBatch(owner, batch), { code: "INVALID_DETAIL" });
  assert.equal((await api.loadPendingImport(owner)).batchId, batch);
});
test("rollback requires a matching operation, batch and state", async () => {
  const rollback = {
    batch_id: batch,
    state: "rolled_back",
    void_count: 1,
    replayed: false,
    rollback_operation_id: operation,
  };
  for (const invalid of [
    receipt,
    { ...rollback, rollback_operation_id: null },
    { ...rollback, batch_id: owner },
  ]) {
    const api = fixture(async () => success(invalid));
    await assert.rejects(api.rollbackFinanceImport(owner, operation, batch), { uncertain: true });
    assert.equal((await api.loadPendingImport(owner)).operationId, operation);
  }
  const api = fixture(async () => success(rollback));
  await api.rollbackFinanceImport(owner, operation, batch);
  assert.equal(await api.loadPendingImport(owner), null);
});
test("database rejection clears pending while fetch failure keeps it", async () => {
  for (const [code, uncertain] of [
    ["P0001", false],
    ["ECONNRESET", true],
  ]) {
    const api = fixture(async () => ({ data: null, error: { message: "STALE_IMPORT_CONTEXT", code } }));
    await assert.rejects(api.confirmFinanceImport(owner, batch, request), { uncertain });
    assert.equal(!!(await api.loadPendingImport(owner)), uncertain);
  }
});
test("corrupt, inconsistent or cross-owner local receipts never mean ready", async () => {
  for (const raw of [
    "",
    "{",
    JSON.stringify({ owner, command: "confirm", operationId: operation, batchId: batch }),
    JSON.stringify({ owner: operation, command: "confirm", operationId: batch, batchId: batch }),
  ]) {
    await assert.rejects(fixture(null, raw).loadPendingImport(owner), { code: "INVALID_PENDING" });
  }
});
