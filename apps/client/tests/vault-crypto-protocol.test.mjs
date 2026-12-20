import test from "node:test";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { randomBytes, pbkdf2Sync, createCipheriv, createDecipheriv, createHash } from "node:crypto";
import {
  VAULT_GCM_OVERHEAD_BYTES,
  VAULT_KDF_ITERATIONS,
  bytesToHex,
  createVaultKeys,
  decryptVaultMetadata,
  decryptVaultEntry,
  encryptVaultEntry,
  rewrapVaultKeys,
  decryptVaultFolderName,
  encryptVaultFolderName,
  unlockVaultWithPassphrase,
  unlockVaultWithRecoveryKey,
  wipeVaultKey,
} from "../src/features/vault/domain/vaultCryptoProtocol.ts";

const OWNER = "123e4567-e89b-42d3-a456-426614174000";
const OTHER_OWNER = "123e4567-e89b-42d3-b456-426614174000";
const ENTRY = "123e4567-e89b-42d3-b456-426614174001";
const PASSPHRASE = "correct horse battery staple 2026";

const cryptoPort = {
  async randomBytes(length) { return new Uint8Array(randomBytes(length)); },
  digestSha256(bytes) { return new Uint8Array(createHash("sha256").update(bytes).digest()); },
  async derivePassphraseKey(passphrase, salt, iterations) {
    return new Uint8Array(pbkdf2Sync(passphrase, salt, iterations, 32, "sha256"));
  },
  async encryptAes256Gcm(key, plaintext, additionalData) {
    const nonce = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, nonce, { authTagLength: 16 });
    cipher.setAAD(additionalData);
    return new Uint8Array(Buffer.concat([nonce, cipher.update(plaintext), cipher.final(), cipher.getAuthTag()]));
  },
  async decryptAes256Gcm(key, combined, additionalData) {
    if (combined.length < VAULT_GCM_OVERHEAD_BYTES) throw new Error("bad ciphertext");
    const nonce = combined.subarray(0, 12);
    const tag = combined.subarray(combined.length - 16);
    const ciphertext = combined.subarray(12, combined.length - 16);
    const decipher = createDecipheriv("aes-256-gcm", key, nonce, { authTagLength: 16 });
    decipher.setAAD(additionalData);
    decipher.setAuthTag(tag);
    return new Uint8Array(Buffer.concat([decipher.update(ciphertext), decipher.final()]));
  },
};

test("creates passphrase and independent recovery envelopes for one random vault key", async () => {
  const stages = [];
  const created = await createVaultKeys(OWNER, PASSPHRASE, cryptoPort, stage => stages.push(stage));
  assert.deepEqual(stages, ["random_material", "passphrase_kdf", "passphrase_wrap", "recovery_wrap"]);
  assert.equal(created.envelope.iterations, VAULT_KDF_ITERATIONS);
  assert.equal(created.masterKey.length, 32);
  assert.equal(created.recoveryKey.length, 64);
  assert.deepEqual(await unlockVaultWithPassphrase(OWNER, PASSPHRASE, created.envelope, cryptoPort), created.masterKey);
  assert.deepEqual(await unlockVaultWithRecoveryKey(OWNER, created.recoveryKey, created.envelope, cryptoPort), created.masterKey);
});

test("wrong passphrase, wrong owner, and tampered envelope fail closed", async () => {
  const created = await createVaultKeys(OWNER, PASSPHRASE, cryptoPort);
  await assert.rejects(unlockVaultWithPassphrase(OWNER, "different passphrase here", created.envelope, cryptoPort), /VAULT_UNLOCK_FAILED/);
  await assert.rejects(unlockVaultWithPassphrase("123e4567-e89b-42d3-b456-426614174000", PASSPHRASE, created.envelope, cryptoPort), /VAULT_UNLOCK_FAILED/);
  const tampered = { ...created.envelope, passphraseWrap: created.envelope.recoveryWrap };
  await assert.rejects(unlockVaultWithPassphrase(OWNER, PASSPHRASE, tampered, cryptoPort), /VAULT_UNLOCK_FAILED/);
});

test("AES-GCM ciphertext authenticates owner, entry, and purpose context", async () => {
  const created = await createVaultKeys(OWNER, PASSPHRASE, cryptoPort);
  const plaintext = new TextEncoder().encode("synthetic encrypted fixture");
  const metadata = new TextEncoder().encode(JSON.stringify({ title: "fixture.pdf", tags: ["test"] }));
  const encrypted = await encryptVaultEntry(OWNER, ENTRY, created.masterKey, plaintext, metadata, cryptoPort);
  assert.equal(encrypted.payload.length, plaintext.length + VAULT_GCM_OVERHEAD_BYTES);
  assert.deepEqual(await decryptVaultEntry(OWNER, ENTRY, created.masterKey, encrypted, cryptoPort), { plaintext, metadataJson: metadata });
  await assert.rejects(decryptVaultEntry("123e4567-e89b-42d3-b456-426614174000", ENTRY, created.masterKey, encrypted, cryptoPort), /VAULT_ENTRY_DECRYPT_FAILED/);
  await assert.rejects(decryptVaultEntry(OWNER, "123e4567-e89b-42d3-b456-426614174002", created.masterKey, encrypted, cryptoPort), /VAULT_ENTRY_DECRYPT_FAILED/);
});

test("tampered payload and metadata are not returned as plaintext", async () => {
  const created = await createVaultKeys(OWNER, PASSPHRASE, cryptoPort);
  const encrypted = await encryptVaultEntry(OWNER, ENTRY, created.masterKey, new Uint8Array([1, 2, 3]), new Uint8Array([4, 5]), cryptoPort);
  encrypted.payload[15] ^= 1;
  await assert.rejects(decryptVaultEntry(OWNER, ENTRY, created.masterKey, encrypted, cryptoPort), /VAULT_ENTRY_DECRYPT_FAILED/);
});

test("encrypted metadata can be unlocked independently and size is bounded", async () => {
  const created = await createVaultKeys(OWNER, PASSPHRASE, cryptoPort);
  const metadata = new TextEncoder().encode(JSON.stringify({ title: "private-name.pdf", tags: ["private"] }));
  const encrypted = await encryptVaultEntry(OWNER, ENTRY, created.masterKey, new Uint8Array([7]), metadata, cryptoPort);
  assert.deepEqual(await decryptVaultMetadata(OWNER, ENTRY, created.masterKey, encrypted.metadata, cryptoPort), metadata);
  await assert.rejects(decryptVaultMetadata(OTHER_OWNER, ENTRY, created.masterKey, encrypted.metadata, cryptoPort), /VAULT_METADATA_DECRYPT_FAILED/);
  await assert.rejects(encryptVaultEntry(OWNER, ENTRY, created.masterKey, new Uint8Array([7]), new Uint8Array(65_537), cryptoPort), /VAULT_METADATA_TOO_LARGE/);
});

test("recovery key is high-entropy hex and zeroization clears key buffers", async () => {
  const created = await createVaultKeys(OWNER, PASSPHRASE, cryptoPort);
  assert.match(created.recoveryKey, /^[0-9a-f]{64}$/);
  assert.notEqual(bytesToHex(created.masterKey), created.recoveryKey);
  wipeVaultKey(created.masterKey);
  assert.equal(created.masterKey.every(value => value === 0), true);
});

test("passphrases are normalized, bounded, and require sufficient length", async () => {
  await assert.rejects(createVaultKeys(OWNER, "short", cryptoPort), /PASSPHRASE_REQUIREMENTS/);
  await assert.rejects(createVaultKeys(OWNER, "a".repeat(257), cryptoPort), /PASSPHRASE_REQUIREMENTS/);
  const decomposed = await createVaultKeys(OWNER, "Cafe\u0301 long phrase 2026", cryptoPort);
  assert.deepEqual(await unlockVaultWithPassphrase(OWNER, "Café long phrase 2026", decomposed.envelope, cryptoPort), decomposed.masterKey);
});

test("secret rotation keeps the same vault master key and authenticates folder names", async () => {
  const created = await createVaultKeys(OWNER, PASSPHRASE, cryptoPort);
  const masterKey = created.masterKey.slice();
  const rotated = await rewrapVaultKeys(OWNER, masterKey, "new correct horse battery staple 2026", cryptoPort);
  assert.deepEqual(rotated.masterKey, masterKey);
  assert.deepEqual(await unlockVaultWithPassphrase(OWNER, "new correct horse battery staple 2026", rotated.envelope, cryptoPort), masterKey);
  await assert.rejects(unlockVaultWithPassphrase(OWNER, PASSPHRASE, rotated.envelope, cryptoPort), /VAULT_UNLOCK_FAILED/);
  assert.deepEqual(await unlockVaultWithRecoveryKey(OWNER, rotated.recoveryKey, rotated.envelope, cryptoPort), masterKey);
  const folderId = "123e4567-e89b-42d3-b456-426614174002";
  const cipher = await encryptVaultFolderName(OWNER, folderId, masterKey, "Identity & travel", cryptoPort);
  assert.equal(await decryptVaultFolderName(OWNER, folderId, masterKey, cipher, cryptoPort), "Identity & travel");
  await assert.rejects(decryptVaultFolderName(OTHER_OWNER, folderId, masterKey, cipher, cryptoPort), /VAULT_FOLDER_DECRYPT_FAILED/);
});

test("encryption stops when the Vault locks during key generation", async () => {
  const masterKey = new Uint8Array(32).fill(13);
  const entryKey = new Uint8Array(32).fill(21);
  const { promise: randomBytes, resolve } = Promise.withResolvers();
  const crypto = {
    ...cryptoPort,
    randomBytes: () => randomBytes,
    encryptAes256Gcm: () => assert.fail("Cancelled encryption reached the crypto provider"),
  };
  const operation = encryptVaultEntry(OWNER, ENTRY, masterKey, new Uint8Array([1]), new Uint8Array([2]), crypto);
  wipeVaultKey(masterKey);
  resolve(entryKey);
  await assert.rejects(operation, /INVALID_VAULT_KEY/);
  assert.deepEqual(entryKey, new Uint8Array(32));
});

test("rotation stops when the Vault locks during key derivation", async () => {
  const masterKey = new Uint8Array(32).fill(13);
  const derivedKey = new Uint8Array(32).fill(21);
  const { promise: deriving, resolve: start } = Promise.withResolvers();
  const { promise: derived, resolve: finish } = Promise.withResolvers();
  const crypto = {
    ...cryptoPort,
    derivePassphraseKey: () => { start(); return derived; },
    encryptAes256Gcm: () => assert.fail("Cancelled rotation reached the crypto provider"),
  };
  const operation = rewrapVaultKeys(OWNER, masterKey, PASSPHRASE, crypto);
  await deriving;
  wipeVaultKey(masterKey);
  finish(derivedKey);
  await assert.rejects(operation, /INVALID_VAULT_KEY/);
  assert.deepEqual(derivedKey, new Uint8Array(32));
});

test("plaintext and document key are cleared when decryption finishes after lock", async () => {
  const masterKey = new Uint8Array(32).fill(13);
  const encrypted = await encryptVaultEntry(OWNER, ENTRY, masterKey, new Uint8Array([1, 2, 3]), new Uint8Array([4]), cryptoPort);
  const { promise: decrypting, resolve: start } = Promise.withResolvers();
  const { promise: permitFinish, resolve: finish } = Promise.withResolvers();
  let deliveredPlaintext;
  let entryKey;
  const crypto = {
    ...cryptoPort,
    async decryptAes256Gcm(key, input, aad) {
      const plaintext = await cryptoPort.decryptAes256Gcm(key, input, aad);
      if (input === encrypted.wrappedEntryKey) entryKey = plaintext;
      if (input === encrypted.payload) {
        deliveredPlaintext = plaintext;
        start();
        await permitFinish;
      }
      return plaintext;
    },
  };
  const operation = decryptVaultEntry(OWNER, ENTRY, masterKey, encrypted, crypto);
  await decrypting;
  wipeVaultKey(masterKey);
  finish();
  await assert.rejects(operation, /VAULT_ENTRY_DECRYPT_FAILED/);
  assert.deepEqual(deliveredPlaintext, new Uint8Array(3));
  assert.deepEqual(entryKey, new Uint8Array(32));
});

// Exercise the wire format independently of the Node cipher and PBKDF2 APIs.
// The mobile Expo implementation still needs a physical cross-client check.
const webCryptoPort = {
  ...cryptoPort,
  async derivePassphraseKey(passphrase, salt, iterations) {
    const bytes = new TextEncoder().encode(passphrase);
    const key = await crypto.subtle.importKey("raw", bytes, "PBKDF2", false, ["deriveBits"]);
    return new Uint8Array(await crypto.subtle.deriveBits({
      name: "PBKDF2", hash: "SHA-256", salt, iterations,
    }, key, 256));
  },
  async encryptAes256Gcm(raw, plaintext, additionalData) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt"]);
    const sealed = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData }, key, plaintext);
    const combined = new Uint8Array(iv.length + sealed.byteLength);
    combined.set(iv);
    combined.set(new Uint8Array(sealed), iv.length);
    return combined;
  },
  async decryptAes256Gcm(raw, combined, additionalData) {
    const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
    const iv = combined.subarray(0, 12);
    return new Uint8Array(await crypto.subtle.decrypt({
      name: "AES-GCM", iv, additionalData,
    }, key, combined.subarray(12)));
  },
};

for (const [direction, writer, reader] of [
  ["Node to Web Crypto", cryptoPort, webCryptoPort],
  ["Web Crypto to Node", webCryptoPort, cryptoPort],
]) {
  test(direction + " preserves Vault envelopes, PDF bytes and authenticated metadata", async () => {
    const file = new URL("../../../docs/test-fixtures/vault-synthetic-one-page.pdf", import.meta.url);
    const plaintext = new Uint8Array(await readFile(file));
    const metadataJson = new TextEncoder().encode(JSON.stringify({ title: "Synthetic PDF" }));
    const password = "synthetic cafe\u0301 fixture";
    const created = await createVaultKeys(OWNER, password, writer);
    const envelope = JSON.parse(JSON.stringify(created.envelope));
    const key = await unlockVaultWithPassphrase(OWNER, password.normalize("NFC"), envelope, reader);
    const recovered = await unlockVaultWithRecoveryKey(OWNER, created.recoveryKey, envelope, reader);
    assert.deepEqual(key, created.masterKey);
    assert.deepEqual(recovered, key);
    const sealed = await encryptVaultEntry(OWNER, ENTRY, created.masterKey, plaintext, metadataJson, writer);
    assert.deepEqual(await decryptVaultEntry(OWNER, ENTRY, recovered, sealed, reader), { plaintext, metadataJson });
    sealed.payload[sealed.payload.length - 1] ^= 1;
    await assert.rejects(decryptVaultEntry(OWNER, ENTRY, key, sealed, reader), /VAULT_ENTRY_DECRYPT_FAILED/);
  });
}
