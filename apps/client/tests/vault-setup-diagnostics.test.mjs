import test from "node:test";
import assert from "node:assert/strict";
import { withVaultSetupTiming } from "../src/features/vault/domain/vaultSetupDiagnostics.ts";

test("setup timing reports only fixed stage, phase, and elapsed time", async () => {
  const events = [];
  const progress = [];
  const result = await withVaultSetupTiming(
    "passphrase_kdf",
    async () => "synthetic private result",
    stage => progress.push(stage),
    event => events.push(event),
  );
  assert.equal(result, "synthetic private result");
  assert.deepEqual(progress, ["passphrase_kdf"]);
  assert.deepEqual(events.map(event => event.phase), ["started", "completed"]);
  assert.deepEqual(Object.keys(events[0]).sort(), ["phase", "stage"]);
  assert.deepEqual(Object.keys(events[1]).sort(), ["elapsedMs", "phase", "stage"]);
  assert.equal(events[1].stage, "passphrase_kdf");
  assert.equal(Number.isFinite(events[1].elapsedMs) && events[1].elapsedMs >= 0, true);
  assert.equal(JSON.stringify(events).includes("synthetic private result"), false);
});

test("failed setup timing excludes exception messages and preserves the original rejection", async () => {
  const events = [];
  const secretSentinel = "do-not-log-passphrase-or-recovery-key";
  await assert.rejects(
    withVaultSetupTiming("initialize_rpc", async () => { throw new Error(secretSentinel); }, undefined, event => events.push(event)),
    new RegExp(secretSentinel),
  );
  assert.deepEqual(events.map(event => event.phase), ["started", "failed"]);
  assert.equal(JSON.stringify(events).includes(secretSentinel), false);
});

test("AES setup substages are available to visible progress callbacks", async () => {
  const progress = [];
  const events = [];
  await withVaultSetupTiming(
    "expo_aes_gcm_encrypt",
    async () => undefined,
    stage => progress.push(stage),
    event => events.push(event),
  );
  assert.deepEqual(progress, ["expo_aes_gcm_encrypt"]);
  assert.deepEqual(events.map(event => event.stage), ["expo_aes_gcm_encrypt", "expo_aes_gcm_encrypt"]);
});

test("default setup logger emits only the fixed timing event, never the operation result", async () => {
  const originalLog = console.log;
  const lines = [];
  const secretSentinel = "private-passphrase-recovery-material";
  console.log = (...args) => lines.push(args);
  try {
    await withVaultSetupTiming("recovery_wrap", async () => secretSentinel);
  } finally {
    console.log = originalLog;
  }
  assert.deepEqual(lines.map(args => args[0]), ["[vault][setup-timing]", "[vault][setup-timing]"]);
  const serialized = JSON.stringify(lines);
  assert.equal(serialized.includes(secretSentinel), false);
  assert.equal(serialized.includes("recovery_wrap"), true);
  assert.equal(serialized.includes("started"), true);
  assert.equal(serialized.includes("completed"), true);
});
