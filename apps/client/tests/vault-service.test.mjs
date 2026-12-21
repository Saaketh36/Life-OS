import test from "node:test";
import { createTestBackend } from "./vault-test-backend.mjs";
import { readFile } from "node:fs/promises";
import { identifyVaultDocument } from "../src/features/vault/domain/filePreflight.ts";
import assert from "node:assert/strict";
import { cryptoPort } from "./vault-test-crypto.mjs";
import { createVaultService, VaultActionError } from "../src/features/vault/data/vaultService.ts";
import { wipeVaultKey } from "../src/features/vault/domain/vaultCryptoProtocol.ts";
import { decodeUtf8 } from "../src/features/vault/domain/utf8.ts";
import { createVaultActionScope } from "../src/features/vault/domain/vaultActionScope.ts";

const OWNER = "123e4567-e89b-42d3-a456-426614174000";
const PASSPHRASE = "synthetic vault passphrase 2026";

const fakeBackend = () => createTestBackend(OWNER);

test("Vault setup reconciles a lost RPC response and remains safe to retry after pre-commit failure", async () => {
  const backend = fakeBackend();
  const originalRpc = backend.rpc.bind(backend);
  let loseFirstResponse = true;
  backend.rpc = async (name, args) => {
    const result = await originalRpc(name, args);
    if (name === "initialize_vault" && loseFirstResponse) {
      loseFirstResponse = false;
      throw new Error("simulated response loss");
    }
    return result;
  };
  const service = createVaultService(backend, cryptoPort);
  const progress = [];
  const created = await service.initialize(PASSPHRASE, OWNER, undefined, stage => progress.push(stage));
  assert.equal((await service.readBootstrap()).configured, true);
  assert.equal(progress.includes("setup_commit_reconciliation"), true);
  const unlocked = await service.unlock(PASSPHRASE, OWNER);
  assert.deepEqual(unlocked.key, created.masterKey);
  unlocked.key.fill(0);

  const retryBackend = fakeBackend();
  const retryRpc = retryBackend.rpc.bind(retryBackend);
  let failBeforeCommit = true;
  retryBackend.rpc = async (name, args) => {
    if (name === "initialize_vault" && failBeforeCommit) {
      failBeforeCommit = false;
      throw new Error("simulated pre-commit failure");
    }
    return retryRpc(name, args);
  };
  const masterBuffers = [];
  const trackingCrypto = {
    ...cryptoPort,
    async randomBytes(length) {
      const bytes = await cryptoPort.randomBytes(length);
      if (length === 32 && masterBuffers.length === 0) masterBuffers.push(bytes);
      return bytes;
    },
  };
  const retryService = createVaultService(retryBackend, trackingCrypto);
  await assert.rejects(retryService.initialize(PASSPHRASE, OWNER), /simulated pre-commit failure/);
  assert.equal(retryBackend.state.envelope, null);
  assert.equal(masterBuffers[0].every(byte => byte === 0), true);
  const retried = await retryService.initialize(PASSPHRASE, OWNER);
  assert.equal((await retryService.readBootstrap()).configured, true);
  assert.equal(retried.masterKey.length, 32);
});

test("authenticated document flow reserves and uploads ciphertext only, then decrypts verified records", async () => {
  const backend = fakeBackend();
  const service = createVaultService(backend, cryptoPort);
  assert.equal((await service.readBootstrap()).configured, false);
  const keys = await service.initialize(PASSPHRASE);
  assert.equal((await service.readBootstrap()).configured, true);
  const plaintext = new TextEncoder().encode("%PDF-1.7\nsynthetic document");
  const prepared = await service.prepareItem(OWNER, keys.masterKey, plaintext, {
    version: 1, title: "Private title", fileName: "passport.pdf", mimeType: "application/pdf", category: "Identity",
    tags: ["travel"], expiryDate: "2028-02-29", updatedAt: "2026-11-27T00:00:00Z",
  }, "document", null);
  assert.equal(plaintext.every(value => value === 0), true);
  assert.equal(backend.state.calls.some(call => JSON.stringify(call.args).includes("Private title")), false);
  await service.uploadPrepared(prepared);
  const stored = backend.state.objects.get(`${OWNER}/${prepared.entryId}`);
  assert.notDeepEqual(stored, new TextEncoder().encode("%PDF-1.7\nsynthetic document"));
  const loaded = await service.loadItems(OWNER, keys.masterKey);
  assert.equal(loaded.entries[0].metadata.title, "Private title");
  const opened = await service.openItem(OWNER, keys.masterKey, loaded.entries[0].row);
  assert.equal(decodeUtf8(opened.plaintext), "%PDF-1.7\nsynthetic document");
  opened.plaintext.fill(0);
  service.wipePreparedItem(prepared);
  assert.equal(prepared.encryptedPayload.every(value => value === 0), true);
});

test("uncertain upload completion is verified server-side and retry is idempotent", async () => {
  const backend = fakeBackend(); const service = createVaultService(backend, cryptoPort);
  const keys = await service.initialize(PASSPHRASE);
  const plain = new TextEncoder().encode("note body");
  const prepared = await service.prepareItem(OWNER, keys.masterKey, plain, {
    version: 1, title: "Secure note", fileName: null, mimeType: "text/plain", category: null, tags: [], expiryDate: null, updatedAt: "2026-11-27T00:00:00Z",
  }, "note", null);
  backend.state.uploadFailure = "after";
  await service.uploadPrepared(prepared);
  const uploadCalls = backend.state.calls.filter(call => call.name === "reserve_vault_entry").length;
  await service.uploadPrepared(prepared);
  assert.equal(backend.state.calls.filter(call => call.name === "reserve_vault_entry").length, uploadCalls + 1);
  assert.equal([...backend.state.entries.values()].length, 1);
  service.wipePreparedItem(prepared);
});

test("owner changes and unexpected object paths stop before upload", async () => {
  const backend = fakeBackend(); const service = createVaultService(backend, cryptoPort);
  const keys = await service.initialize(PASSPHRASE);
  const plain = new TextEncoder().encode("%PDF-1.7\nfile");
  const prepared = await service.prepareItem(OWNER, keys.masterKey, plain, {
    version: 1, title: "File", fileName: "file.pdf", mimeType: "application/pdf", category: null, tags: [], expiryDate: null, updatedAt: "2026-11-27T00:00:00Z",
  }, "document", null);
  backend.state.wrongPath = true;
  await assert.rejects(service.uploadPrepared(prepared), /INVALID_VAULT_RESERVATION/);
  assert.equal(backend.state.objects.size, 0);
  backend.state.owner = "123e4567-e89b-42d3-b456-426614174000";
  await assert.rejects(service.loadItems(OWNER, keys.masterKey), /VAULT_OWNER_CHANGED/);
  service.wipePreparedItem(prepared);
});

test("interrupted entry deletion is reconciled and releases committed quota", async () => {
  const backend = fakeBackend();
  const service = createVaultService(backend, cryptoPort);
  const entryId = "323e4567-e89b-42d3-b456-000000000001";
  const storageKey = `${OWNER}/${entryId}`;
  backend.state.entries.set(entryId, { id: entryId, storage_key: storageKey, accounted_bytes: "120", state: "deleting" });
  backend.state.objects.set(storageKey, new Uint8Array([1, 2, 3]));
  backend.state.committed = 120;
  backend.state.reconcileItems = [{ entry_id: entryId, storage_key: storageKey, state: "deleting", operation: "entry_delete" }];

  assert.equal(await service.reconcileUploads(OWNER), 1);
  assert.equal(backend.state.objects.has(storageKey), false);
  assert.equal(backend.state.entries.has(entryId), false);
  assert.equal(backend.state.committed, 0);
  assert.equal(backend.state.calls.some(call => call.name === "finish_delete_vault_entry"), true);
  assert.equal(backend.state.calls.some(call => call.name === "finish_cancel_vault_upload"), false);
});

test("secure note edits create a new ciphertext revision and tombstone the previous object", async () => {
  const backend = fakeBackend(); const service = createVaultService(backend, cryptoPort);
  const keys = await service.initialize(PASSPHRASE);
  const metadata = { version: 1, title: "Synthetic note", fileName: null, mimeType: "text/plain", category: null, tags: [], expiryDate: null,
    updatedAt: "2026-11-27T00:00:00Z" };
  const original = await service.prepareItem(OWNER, keys.masterKey, new TextEncoder().encode("original body"), metadata, "note", null);
  await service.uploadPrepared(original);
  const oldRow = (await service.loadItems(OWNER, keys.masterKey)).entries[0].row;
  const replacementPlain = new TextEncoder().encode("edited body");
  const replacement = await service.prepareNoteRevision(OWNER, keys.masterKey, oldRow, replacementPlain, metadata);
  assert.equal(replacementPlain.every(value => value === 0), true);
  assert.equal(replacement.replacement.entryId, original.entryId);
  backend.state.uploadFailure = "after";
  await service.uploadPrepared(replacement);
  await service.uploadPrepared(replacement);
  const current = await service.loadItems(OWNER, keys.masterKey);
  assert.equal(current.entries.length, 1);
  assert.equal(current.entries[0].row.id, replacement.entryId);
  assert.equal(backend.state.entries.get(original.entryId).state, "deleting");
  const opened = await service.openItem(OWNER, keys.masterKey, current.entries[0].row);
  assert.equal(decodeUtf8(opened.plaintext), "edited body");
  opened.plaintext.fill(0);
  service.wipePreparedItem(original); service.wipePreparedItem(replacement); wipeVaultKey(keys.masterKey);
});

test("encrypted backup omits plaintext metadata and restores idempotently after full local verification", async () => {
  const sourceBackend = fakeBackend();
  const source = createVaultService(sourceBackend, cryptoPort);
  const keys = await source.initialize(PASSPHRASE);
  const note = await source.prepareItem(OWNER, keys.masterKey, new TextEncoder().encode("synthetic private note body"), {
    version: 1, title: "synthetic confidential note title", fileName: null, mimeType: "text/plain", category: "private category",
    tags: ["fixture"], expiryDate: null, updatedAt: "2026-11-27T00:00:00Z",
  }, "note", null);
  await source.uploadPrepared(note);

  const artifacts = new Map();
  const count = await source.createEncryptedBackup(OWNER, keys.masterKey, async (name, bytes) => artifacts.set(name, bytes.slice()));
  assert.equal(count, 1);
  const manifestName = "lifeos-vault-backup.json";
  const manifestBytes = artifacts.get(manifestName);
  const manifestText = new TextDecoder().decode(manifestBytes);
  assert.equal(manifestText.includes("synthetic confidential note title"), false);
  assert.equal(manifestText.includes("private category"), false);

  const destinationBackend = fakeBackend();
  const destination = createVaultService(destinationBackend, cryptoPort);
  const restored = await destination.restoreEncryptedBackup(OWNER, keys.masterKey, manifestBytes,
    { kind: "passphrase", value: PASSPHRASE }, async name => artifacts.get(name)?.slice() ?? new Uint8Array());
  assert.deepEqual(restored, { restoredEntries: 1, restoredFolders: 0, alreadyPresent: 0 });
  const restoredItems = await destination.loadItems(OWNER, keys.masterKey);
  assert.equal(restoredItems.entries[0].metadata.title, "synthetic confidential note title");
  const opened = await destination.openItem(OWNER, keys.masterKey, restoredItems.entries[0].row);
  assert.equal(decodeUtf8(opened.plaintext), "synthetic private note body");
  opened.plaintext.fill(0);

  const replay = await destination.restoreEncryptedBackup(OWNER, keys.masterKey, manifestBytes,
    { kind: "passphrase", value: PASSPHRASE }, async name => artifacts.get(name)?.slice() ?? new Uint8Array());
  assert.deepEqual(replay, { restoredEntries: 0, restoredFolders: 0, alreadyPresent: 1 });
  assert.equal(destinationBackend.state.entries.size, 1);

  // A permanent deletion keeps the reservation tombstone. Restore uses a new
  // authenticated record and converges on that same record on subsequent retries.
  destinationBackend.state.entries.delete(note.entryId);
  destinationBackend.state.objects.delete(`${OWNER}/${note.entryId}`);
  destinationBackend.state.committed = 0;
  const restoredCopy = await destination.restoreEncryptedBackup(OWNER, keys.masterKey, manifestBytes,
    { kind: "passphrase", value: PASSPHRASE }, async name => artifacts.get(name).slice());
  assert.equal(restoredCopy.restoredEntries, 1);
  const copy = (await destination.loadItems(OWNER, keys.masterKey)).entries[0];
  assert.notEqual(copy.row.id, note.entryId);
  const reopened = await destination.openItem(OWNER, keys.masterKey, copy.row);
  assert.equal(decodeUtf8(reopened.plaintext), "synthetic private note body");
  reopened.plaintext.fill(0);
  const copyReplay = await destination.restoreEncryptedBackup(OWNER, keys.masterKey, manifestBytes,
    { kind: "passphrase", value: PASSPHRASE }, async name => artifacts.get(name).slice());
  assert.deepEqual(copyReplay, { restoredEntries: 0, restoredFolders: 0, alreadyPresent: 1 });
  assert.equal(destinationBackend.state.entries.size, 1);
  for (const bytes of artifacts.values()) bytes.fill(0);
  source.wipePreparedItem(note);
  wipeVaultKey(keys.masterKey);
});

test("restore verifies whole-manifest authentication before any mutation", async () => {
  const source = createVaultService(fakeBackend(), cryptoPort);
  const keys = await source.initialize(PASSPHRASE);
  const artifacts = new Map();
  await source.createEncryptedBackup(OWNER, keys.masterKey, async (name, bytes) => artifacts.set(name, bytes.slice()));
  const manifestName = "lifeos-vault-backup.json";
  const mutableManifest = JSON.parse(decodeUtf8(artifacts.get(manifestName)));
  mutableManifest.createdAt = "2026-12-02T00:00:00.000Z";
  const changed = new TextEncoder().encode(JSON.stringify(mutableManifest));
  const destinationBackend = fakeBackend();
  const destination = createVaultService(destinationBackend, cryptoPort);
  await assert.rejects(destination.restoreEncryptedBackup(OWNER, keys.masterKey, changed,
    { kind: "recovery", value: keys.recoveryKey }, async name => artifacts.get(name).slice()), /VAULT_BACKUP_PROOF_INVALID/);
  assert.equal(destinationBackend.state.envelope, null);
  assert.equal(destinationBackend.state.objects.size, 0);
  wipeVaultKey(keys.masterKey);
});

test("confirmed rotation commits once, and a locked action never commits a prepared envelope", async () => {
  const backend = fakeBackend();
  const service = createVaultService(backend, cryptoPort);
  const keys = await service.initialize(PASSPHRASE);
  let active = true;
  const action = createVaultActionScope(() => active);
  const pending = await service.prepareUnlockSecrets(OWNER, keys.masterKey, "another synthetic passphrase", action);
  assert.equal(backend.state.envelope.revision, 1);
  active = false;
  await assert.rejects(service.commitUnlockSecrets(pending, action), /VAULT_ACTION_ENDED/);
  assert.equal(backend.state.envelope.revision, 1);
  await service.commitUnlockSecrets(pending, createVaultActionScope(() => true));
  await service.commitUnlockSecrets(pending, createVaultActionScope(() => true));
  assert.equal(backend.state.envelope.revision, 2);
  assert.equal(backend.state.calls.filter(call => call.name === "update_vault_envelope").length, 1);
  const recovered = await service.recover(pending.recoveryKey);
  assert.deepEqual(recovered.key, keys.masterKey);
  wipeVaultKey(recovered.key);
  wipeVaultKey(keys.masterKey);
});

test("a result arriving after the vault locks is discarded and wiped", async () => {
  let active = true;
  const action = createVaultActionScope(() => active);
  const result = Uint8Array.of(10, 20, 30);
  assert.equal(action.accept(result), result);
  active = false;
  assert.throws(() => action.accept(result, wipeVaultKey), /VAULT_ACTION_ENDED/);
  assert.deepEqual(result, new Uint8Array(3));
});

test("backup verification rejects a bad checksum before initializing or uploading", async () => {
  const source = createVaultService(fakeBackend(), cryptoPort);
  const keys = await source.initialize(PASSPHRASE);
  const item = await source.prepareItem(OWNER, keys.masterKey, new TextEncoder().encode("note"), {
    version: 1, title: "fixture", fileName: null, mimeType: "text/plain", category: null, tags: [], expiryDate: null,
    updatedAt: "2026-11-27T00:00:00Z",
  }, "note", null);
  await source.uploadPrepared(item);
  const artifacts = new Map();
  await source.createEncryptedBackup(OWNER, keys.masterKey, async (name, bytes) => artifacts.set(name, bytes.slice()));
  const destinationBackend = fakeBackend();
  const destination = createVaultService(destinationBackend, cryptoPort);
  const blobName = [...artifacts.keys()].find(name => name.endsWith(".bin"));
  artifacts.get(blobName)[0] ^= 1;
  await assert.rejects(destination.restoreEncryptedBackup(OWNER, keys.masterKey, artifacts.get("lifeos-vault-backup.json"),
    { kind: "passphrase", value: PASSPHRASE }, async name => artifacts.get(name).slice()), /VAULT_BACKUP_CHECKSUM_MISMATCH/);
  assert.equal(destinationBackend.state.envelope, null);
  assert.equal(destinationBackend.state.objects.size, 0);
  wipeVaultKey(keys.masterKey);
});

test("locking during setup derivation wipes key material and stops before wrapping or saving", async () => {
  const backend = fakeBackend();
  let active = true;
  const buffers = [];
  let wraps = 0;
  const port = {
    ...cryptoPort,
    async randomBytes(size) {
      const bytes = new Uint8Array(size).fill(7);
      buffers.push(bytes);
      return bytes;
    },
    async derivePassphraseKey() {
      active = false;
      const key = new Uint8Array(32).fill(8);
      buffers.push(key);
      return key;
    },
    async encryptAes256Gcm() { wraps++; throw Error("unexpected wrap"); },
  };
  const service = createVaultService(backend, port);
  await assert.rejects(service.initialize(PASSPHRASE, OWNER, createVaultActionScope(() => active)), /VAULT_ACTION_ENDED/);
  assert.equal(wraps, 0);
  assert.equal(backend.state.calls.some(call => call.name === "initialize_vault"), false);
  assert.equal(buffers.length, 4);
  assert.ok(buffers.every(bytes => bytes.every(byte => byte === 0)));
});

test("unlock failures reach the UI as safe action codes without changing the envelope", async () => {
  const backend = fakeBackend();
  const service = createVaultService(backend, cryptoPort);
  const created = await service.initialize(PASSPHRASE, OWNER);
  const before = structuredClone(backend.state.envelope);
  const isFailure = code => error => error instanceof VaultActionError && error.code === code && error.message === code;
  await assert.rejects(service.unlock(PASSPHRASE + "x", OWNER), isFailure("VAULT_UNLOCK_FAILED"));
  const wrongKey = (created.recoveryKey[0] === "a" ? "b" : "a") + created.recoveryKey.slice(1);
  await assert.rejects(service.recover(wrongKey, OWNER), isFailure("VAULT_RECOVERY_FAILED"));
  assert.deepEqual(backend.state.envelope, before);
  for (const result of [await service.unlock(PASSPHRASE, OWNER), await service.recover(created.recoveryKey, OWNER)]) {
    assert.deepEqual(result.key, created.masterKey);
    wipeVaultKey(result.key);
  }
  wipeVaultKey(created.masterKey);
});

test("picker PDF round-trips without manual title, category, tags or expiry", async () => {
  const backend = fakeBackend();
  const service = createVaultService(backend, cryptoPort);
  const keys = await service.initialize(PASSPHRASE);
  const bytes = await readFile(new URL("../../../docs/test-fixtures/vault-synthetic-one-page.pdf", import.meta.url));
  const document = identifyVaultDocument("LifeOSQA644e5b3bd14.pdf", "application/pdf");
  const prepared = await service.prepareItem(OWNER, keys.masterKey, new Uint8Array(bytes), {
    ...document, version: 1, category: null, tags: [], expiryDate: null, updatedAt: new Date().toISOString(),
  }, "document", null);
  await service.uploadPrepared(prepared);
  assert.equal(backend.state.objects.size, 1);
  const { entries } = await service.loadItems(OWNER, keys.masterKey);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].metadata.fileName, document.fileName);
  assert.equal(entries[0].metadata.title, "LifeOSQA644e5b3bd14");
  const opened = await service.openItem(OWNER, keys.masterKey, entries[0].row);
  assert.deepEqual(opened.plaintext, new Uint8Array(bytes));
  opened.plaintext.fill(0);
  service.wipePreparedItem(prepared);
  wipeVaultKey(keys.masterKey);
});

test("Vault metadata reads bound concurrent crypto work and preserve row order", async t => {
  const backend = fakeBackend();
  let inflight = 0, peak = 0;
  const decrypted = [];
  const service = createVaultService(backend, {
    ...cryptoPort,
    async decryptAes256Gcm(...args) {
      peak = Math.max(peak, ++inflight);
      try {
        await new Promise(resolve => setImmediate(resolve));
        const bytes = await cryptoPort.decryptAes256Gcm(...args);
        decrypted.push(bytes);
        return bytes;
      } finally { inflight--; }
    },
  });
  const { masterKey } = await service.initialize(PASSPHRASE);
  const titles = Array.from({ length: 65 }, (_, i) => "Synthetic row " + i);
  for (const title of titles) {
    const item = await service.prepareItem(OWNER, masterKey, new Uint8Array([1]), {
      version: 1, title, category: null, tags: [], expiryDate: null, fileName: null,
      mimeType: "text/plain", updatedAt: "2026-12-01T00:00:00Z",
    }, "note", null);
    await service.uploadPrepared(item);
    service.wipePreparedItem(item);
  }
  peak = 0;
  decrypted.length = 0;
  const loaded = await service.loadItems(OWNER, masterKey);
  t.diagnostic("Concurrent metadata reads: " + peak);
  assert.deepEqual(loaded.entries.map(entry => entry.metadata.title), titles);
  assert.equal(decrypted.length, titles.length);
  assert.ok(decrypted.every(bytes => bytes.every(b => b === 0)));
  assert.ok(peak > 0 && peak <= 16);
  const first = [...backend.state.entries.values()][0];
  const modified = Buffer.from(first.encrypted_metadata, "base64");
  modified[modified.length - 1] ^= 1;
  first.encrypted_metadata = modified.toString("base64");
  decrypted.length = 0;
  await assert.rejects(service.loadItems(OWNER, masterKey), /VAULT_METADATA_DECRYPT_FAILED/);
  assert.equal(inflight, 0);
  assert.ok(decrypted.length < 16);
  assert.ok(decrypted.every(bytes => bytes.every(b => b === 0)));
  wipeVaultKey(masterKey);
});

test("cleanup validates the whole batch before removing any object", async () => {
  const id = "323e4567-e89b-42d3-b456-000000000001";
  const key = OWNER + "/" + id;
  const valid = { entry_id: id, storage_key: key, state: "deleting", operation: "entry_delete" };
  const secondId = "323e4567-e89b-42d3-b456-000000000002";
  for (const invalid of [
    { operation: "unknown" },
    { entry_id: "", storage_key: OWNER + "/" },
    { storage_key: "other/" + id },
    { state: "active" },
    { ...valid, operation: "upload_cancel" }, // conflicting instructions for the same object
  ]) {
    const backend = fakeBackend();
    backend.state.reconcileItems = [valid, { ...valid, entry_id: secondId, storage_key: OWNER + "/" + secondId, ...invalid }];
    const removed = [];
    backend.remove = async keys => removed.push(...keys);
    await assert.rejects(createVaultService(backend, cryptoPort).reconcileUploads(OWNER), VaultActionError);
    assert.deepEqual(removed, []);
    assert.deepEqual(backend.state.calls.map(c => c.name), ["reconcile_vault_uploads"]);
  }
});

test("a stale delete target is rejected before starting the deletion", async () => {
  const backend = fakeBackend();
  const service = createVaultService(backend, cryptoPort);
  const id = backend.randomUUID();
  await assert.rejects(service.deleteItem(OWNER, {
    id, revision: 1, storageKey: OWNER + "/" + backend.randomUUID(),
  }), VaultActionError);
  assert.deepEqual(backend.state.calls, []);
});

test("interrupted Storage deletion keeps quota until reconciliation confirms removal", async () => {
  for (const responseLost of [false, true]) {
    const backend = fakeBackend();
    const { state, remove } = backend;
    const service = createVaultService(backend, cryptoPort);
    const id = backend.randomUUID();
    const key = OWNER + "/" + id;
    state.entries.set(id, { id, revision: "1", storage_key: key, accounted_bytes: "120", state: "active" });
    state.objects.set(key, new Uint8Array([1, 2, 3]));
    state.committed = 120;
    backend.remove = async keys => {
      assert.deepEqual(keys, [key]);
      if (responseLost) await remove(keys);
      throw new Error("interrupted");
    };
    await assert.rejects(service.deleteItem(OWNER, { id, revision: 1, storageKey: key }), /interrupted/);
    assert.equal(state.entries.get(id).state, "deleting");
    assert.equal(state.objects.has(key), !responseLost);
    assert.equal(state.committed, 120);
    assert.equal(state.calls.some(c => c.name === "finish_delete_vault_entry"), false);
    backend.remove = remove;
    state.reconcileItems = [{ entry_id: id, storage_key: key, state: "deleting", operation: "entry_delete" }];
    assert.equal(await service.reconcileUploads(OWNER), 1);
    assert.equal(state.entries.size, 0);
    assert.equal(state.objects.size, 0);
    assert.equal(state.committed, 0);
  }
});

test("changing account during a cleanup request stops removal before Storage", async () => {
  for (const action of ["deleteItem", "cancelUpload", "reconcileUploads"]) {
    const backend = fakeBackend();
    const id = backend.randomUUID();
    const storageKey = OWNER + "/" + id;
    const item = { state: "deleting", entry_id: id, storage_key: storageKey, operation: "upload_cancel" };
    backend.rpc = async name => {
      backend.state.owner = backend.randomUUID();
      return name === "reconcile_vault_uploads" ? [item] : item;
    };
    let removals = 0;
    backend.remove = async () => { removals++; };
    const service = createVaultService(backend, cryptoPort);
    const target = action === "deleteItem" ? { id, revision: 1, storageKey } : id;
    await assert.rejects(service[action](OWNER, target), VaultActionError);
    assert.equal(removals, 0);
  }
});

test("fresh Vault restores a note from the encrypted backup with only the recovery key", async () => {
  const source = createVaultService(fakeBackend(), cryptoPort);
  const setup = await source.initialize(PASSPHRASE);
  const plaintext = new TextEncoder().encode("Recovery fixture — café");
  const item = await source.prepareItem(OWNER, setup.masterKey, plaintext.slice(), {
    version: 1, title: "Recovered note", fileName: null, mimeType: "text/plain", category: "fixture",
    tags: [], expiryDate: null, updatedAt: "2026-11-27T00:00:00Z",
  }, "note", null);
  await source.uploadPrepared(item);
  const files = new Map();
  await source.createEncryptedBackup(OWNER, setup.masterKey, async (name, data) => files.set(name, data.slice()));
  wipeVaultKey(setup.masterKey);
  const proof = { kind: "recovery", value: setup.recoveryKey };
  const manifest = files.get("lifeos-vault-backup.json");
  const backend = fakeBackend();
  const target = createVaultService(backend, cryptoPort);
  const key = await target.unlockBackup(OWNER, manifest, proof);
  try {
    const read = async name => files.get(name).slice();
    const result = await target.restoreEncryptedBackup(OWNER, key, manifest, proof, read);
    assert.equal(result.restoredEntries, 1);
    const retry = await target.restoreEncryptedBackup(OWNER, key, manifest, proof, read);
    assert.equal(retry.alreadyPresent, 1);
    const { entries } = await target.loadItems(OWNER, key);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].metadata.title, "Recovered note");
    const opened = await target.openItem(OWNER, key, entries[0].row);
    try { assert.deepEqual(opened.plaintext, plaintext); }
    finally { opened.plaintext.fill(0); }
  } finally { wipeVaultKey(key); }
});
