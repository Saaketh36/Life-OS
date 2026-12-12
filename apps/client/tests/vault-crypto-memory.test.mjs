import test from "node:test";
import assert from "node:assert/strict";
import { requestVaultRandomBytes, withVaultKeyCopy } from "../src/features/vault/domain/vaultCryptoMemory.ts";

test("Vault CSPRNG requests are bounded and reject invalid platform output", async () => {
  let called = false;
  const source = async length => { called = true; return new Uint8Array(length); };
  await assert.rejects(requestVaultRandomBytes(source, 0), /SECURE_RANDOM_UNAVAILABLE/);
  await assert.rejects(requestVaultRandomBytes(source, 1025), /SECURE_RANDOM_UNAVAILABLE/);
  assert.equal(called, false);
});

test("Vault CSPRNG accepts only exact-length byte arrays and propagates platform failures", async () => {
  assert.equal((await requestVaultRandomBytes(async length => new Uint8Array(length), 12)).length, 12);
  await assert.rejects(requestVaultRandomBytes(async () => "not bytes", 12), /SECURE_RANDOM_UNAVAILABLE/);
  await assert.rejects(requestVaultRandomBytes(async () => new Uint8Array(11), 12), /SECURE_RANDOM_UNAVAILABLE/);
  await assert.rejects(requestVaultRandomBytes(async () => { throw new Error("CSPRNG unavailable"); }, 12), /CSPRNG unavailable/);
  await assert.rejects(requestVaultRandomBytes(async () => expected, 0), /SECURE_RANDOM_UNAVAILABLE/);
});

test("temporary Vault key copies are zeroed when a platform operation rejects", async () => {
  const source = new Uint8Array([4, 5, 6, 7]);
  let operationCopy;
  await assert.rejects(withVaultKeyCopy(source, async copy => {
    operationCopy = copy;
    await requestVaultRandomBytes(async () => { throw new Error("CSPRNG unavailable"); }, 12);
  }), /CSPRNG unavailable/);
  assert.deepEqual([...operationCopy], [0, 0, 0, 0]);
  assert.deepEqual([...source], [4, 5, 6, 7]);
});

test("Vault key copies are zeroed on successful platform operations", async () => {
  let operationCopy;
  const result = await withVaultKeyCopy(new Uint8Array([9, 8]), async copy => {
    operationCopy = copy;
    return copy[0] + copy[1];
  });
  assert.equal(result, 17);
  assert.deepEqual([...operationCopy], [0, 0]);
});
