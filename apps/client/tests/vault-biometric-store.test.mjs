import test from "node:test";
import assert from "node:assert/strict";
import { createVaultBiometricStore, vaultBiometricEnvelopeBinding } from "../src/features/vault/domain/vaultBiometricProtocol.ts";
import { toBase64, VAULT_CRYPTO_VERSION, VAULT_KDF, VAULT_KDF_ITERATIONS } from "../src/features/vault/domain/vaultCryptoProtocol.ts";

const owner = "123e4567-e89b-42d3-a456-426614174000";
const key = new Uint8Array(32).fill(13);
const revision = 3;
const envelope = {
  version: VAULT_CRYPTO_VERSION,
  kdf: VAULT_KDF,
  iterations: VAULT_KDF_ITERATIONS,
  salt: toBase64(new Uint8Array(16).fill(2)),
  passphraseWrap: toBase64(new Uint8Array(60).fill(3)),
  recoveryWrap: toBase64(new Uint8Array(60).fill(4)),
};

function fakeStore() {
  const values = new Map();
  const calls = [];
  return {
    calls,
    canUseBiometricAuthentication: () => true,
    async setItemAsync(id, value, options) { calls.push(["set", id, options]); values.set(id, value); },
    async getItemAsync(id, options) { calls.push(["get", id, options]); return values.get(id) ?? null; },
    async deleteItemAsync(id, options) { calls.push(["delete", id, options]); values.delete(id); },
  };
}

test("biometric key cache is opt-in, native-only and protected at read and write", async () => {
  const nativeStore = fakeStore();
  const android = createVaultBiometricStore("android", nativeStore);
  assert.equal(android.isAvailable(), true);
  await android.save(owner, revision, envelope, key);
  assert.deepEqual(await android.unlock(owner, revision, envelope), key);
  assert.equal(nativeStore.calls[0][2].requireAuthentication, true);
  assert.equal(nativeStore.calls[1][2].requireAuthentication, true);
  assert.equal(await android.unlock("123e4567-e89b-42d3-b456-426614174000", revision, envelope), null);
  await android.remove(owner);
  assert.equal(await android.unlock(owner, revision, envelope), null);
  const web = createVaultBiometricStore("web", nativeStore);
  assert.equal(web.isAvailable(), false);
  await assert.rejects(web.save(owner, revision, envelope, key), /VAULT_BIOMETRIC_UNAVAILABLE/);
});

test("biometric errors never surface native error text and invalid key sizes are rejected", async () => {
  const store = fakeStore();
  store.getItemAsync = async () => { throw new Error("sensitive native detail"); };
  const biometric = createVaultBiometricStore("android", store);
  await assert.rejects(biometric.unlock(owner, revision, envelope), error => error.message === "VAULT_BIOMETRIC_UNLOCK_FAILED");
  await assert.rejects(biometric.save(owner, revision, envelope, new Uint8Array(12)), /INVALID_VAULT_KEY/);
  await assert.rejects(biometric.save(owner, revision, envelope, new Uint8Array(32)), /INVALID_VAULT_KEY/);
});

test("biometric enrollment is bound to the exact verified envelope and revision", async () => {
  const store = fakeStore();
  const biometric = createVaultBiometricStore("android", store);
  await biometric.save(owner, revision, envelope, key);
  assert.equal(await biometric.unlock(owner, revision + 1, envelope), null);
  const restoredEnvelope = { ...envelope, recoveryWrap: toBase64(new Uint8Array(60).fill(9)) };
  assert.equal(await biometric.unlock(owner, revision, restoredEnvelope), null);
  store.getItemAsync = async () => "0d".repeat(32);
  assert.equal(await biometric.unlock(owner, revision, envelope), null);
  await assert.rejects(biometric.unlock(owner, 0, envelope), /INVALID_VAULT_ENVELOPE_REVISION/);
});

test("biometric revocation invalidates an outstanding read", async () => {
  const store = fakeStore();
  const biometric = createVaultBiometricStore("android", store);
  const { promise: reading, resolve: start } = Promise.withResolvers();
  const { promise: result, resolve: finish } = Promise.withResolvers();
  store.getItemAsync = async () => { start(); return result; };
  const unlocking = biometric.unlock(owner, revision, envelope);
  await reading;
  await biometric.remove(owner);
  finish(vaultBiometricEnvelopeBinding(revision, envelope) + "0d".repeat(32));
  assert.equal(await unlocking, null);
});

test("biometric removal completes after a pending enrollment", async () => {
  const store = fakeStore();
  const { promise: saving, resolve: start } = Promise.withResolvers();
  const { promise: ready, resolve: finish } = Promise.withResolvers();
  const originalSave = store.setItemAsync;
  store.setItemAsync = async (...args) => { start(); await ready; return originalSave(...args); };
  const biometric = createVaultBiometricStore("android", store);
  const enrollment = biometric.save(owner, revision, envelope, key);
  await saving;
  const removal = biometric.remove(owner);
  finish();
  await Promise.all([enrollment, removal]);
  assert.equal(await biometric.unlock(owner, revision, envelope), null);
});
