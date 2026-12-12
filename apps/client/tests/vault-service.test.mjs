import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, pbkdf2Sync, createCipheriv, createDecipheriv, createHash } from "node:crypto";
import { createVaultService } from "../src/features/vault/data/vaultService.ts";
import { VAULT_GCM_OVERHEAD_BYTES, wipeVaultKey } from "../src/features/vault/domain/vaultCryptoProtocol.ts";
import { decodeUtf8 } from "../src/features/vault/domain/utf8.ts";
import { createVaultActionScope } from "../src/features/vault/domain/vaultActionScope.ts";

const OWNER = "123e4567-e89b-42d3-a456-426614174000";
const PASSPHRASE = "synthetic vault passphrase 2026";

const cryptoPort = {
  async randomBytes(length) { return new Uint8Array(randomBytes(length)); },
  digestSha256(bytes) { return new Uint8Array(createHash("sha256").update(bytes).digest()); },
  async derivePassphraseKey(passphrase, salt, iterations) { return new Uint8Array(pbkdf2Sync(passphrase, salt, iterations, 32, "sha256")); },
  async encryptAes256Gcm(key, plain, aad) {
    const nonce = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, nonce, { authTagLength: 16 }); cipher.setAAD(aad);
    return new Uint8Array(Buffer.concat([nonce, cipher.update(plain), cipher.final(), cipher.getAuthTag()]));
  },
  async decryptAes256Gcm(key, combined, aad) {
    if (combined.length < VAULT_GCM_OVERHEAD_BYTES) throw new Error("bad ciphertext");
    const decipher = createDecipheriv("aes-256-gcm", key, combined.subarray(0, 12), { authTagLength: 16 });
    decipher.setAAD(aad); decipher.setAuthTag(combined.subarray(-16));
    return new Uint8Array(Buffer.concat([decipher.update(combined.subarray(12, -16)), decipher.final()]));
  },
};

function fakeBackend() {
  const state = { owner: OWNER, envelope: null, quota: 800_000_000, committed: 0, reserved: 0,
    reservations: new Map(), entries: new Map(), objects: new Map(), reconcileItems: [], calls: [], ids: 0, uploadFailure: "none", wrongPath: false };
  const backend = {
    state,
    async currentUserId() { return state.owner; },
    randomUUID() { state.ids += 1; return `223e4567-e89b-42d3-b456-${String(state.ids).padStart(12, "0")}`; },
    async reservationState(id) { return [...state.reservations.values()].find(item => item.id === id)?.state ?? null; },
    async isActiveEntry(id) { return state.entries.get(id)?.state === "active"; },
    async rpc(name, args = {}) {
      state.calls.push({ name, args: structuredClone(args) });
      if (name === "reconcile_vault_uploads") return state.reconcileItems;
      if (name === "get_vault_envelope") return state.envelope;
      if (name === "get_vault_usage") return state.envelope ? { configured: true, quota_bytes: String(state.quota), committed_bytes: String(state.committed), reserved_bytes: String(state.reserved), available_bytes: String(state.quota - state.committed - state.reserved) } : { configured: false };
      if (name === "initialize_vault") {
        if (state.envelope) throw new Error("already initialized");
        state.envelope = { version: 1, kdf: "pbkdf2-sha256", iterations: 600000, salt: args.p_salt, passphraseWrap: args.p_passphrase_wrap, recoveryWrap: args.p_recovery_wrap, revision: 1 };
        return { revision: 1 };
      }
      if (name === "update_vault_envelope") {
        if (state.envelope.revision !== args.p_expected_revision) throw new Error("REVISION_CONFLICT");
        Object.assign(state.envelope, { salt: args.p_salt, passphraseWrap: args.p_passphrase_wrap,
          recoveryWrap: args.p_recovery_wrap, revision: args.p_expected_revision + 1 });
        return { revision: state.envelope.revision };
      }
      if (name === "reserve_vault_entry") {
        const current = state.reservations.get(args.p_operation_id);
        if (current) return { entry_id: current.id, storage_key: current.key, ciphertext_bytes: current.size, state: current.state, replayed: true };
        const size = args.p_plaintext_bytes + 28;
        const key = state.wrongPath ? `another-owner/${args.p_entry_id}` : `${state.owner}/${args.p_entry_id}`;
        const row = { id: args.p_entry_id, key, size, state: "pending", meta: args.p_encrypted_metadata, wrapped: args.p_wrapped_data_key, kind: args.p_kind, plaintext: args.p_plaintext_bytes };
        state.reservations.set(args.p_operation_id, row); state.reserved += size + Buffer.from(row.meta, "base64").length + Buffer.from(row.wrapped, "base64").length;
        return { entry_id: row.id, storage_key: row.key, ciphertext_bytes: row.size, state: row.state, replayed: false };
      }
      if (name === "reserve_vault_note_revision") {
        const current = state.reservations.get(args.p_operation_id);
        if (current) {
          if (current.replacement?.entryId !== args.p_existing_entry_id || current.replacement.expectedRevision !== args.p_expected_revision) throw new Error("IDEMPOTENCY_CONFLICT");
          return { entry_id: current.id, storage_key: current.key, ciphertext_bytes: current.size, state: current.state, replayed: true, replacement: true };
        }
        const prior = state.entries.get(args.p_existing_entry_id);
        if (!prior || prior.kind !== "note" || prior.state !== "active") throw new Error("NOT_FOUND");
        if (Number(prior.revision) !== args.p_expected_revision) throw new Error("REVISION_CONFLICT");
        if ([...state.reservations.values()].some(row => row.state === "pending" && row.replacement?.entryId === args.p_existing_entry_id)) throw new Error("NOTE_REPLACEMENT_IN_PROGRESS");
        const base = await backend.rpc("reserve_vault_entry", { ...args, p_kind: "note" });
        const created = state.reservations.get(args.p_operation_id);
        created.replacement = { entryId: args.p_existing_entry_id, expectedRevision: args.p_expected_revision };
        return { ...base, replacement: true };
      }
      if (name === "complete_vault_entry") {
        const row = [...state.reservations.values()].find(item => item.id === args.p_entry_id);
        if (!row) throw new Error("missing reservation");
        if (row.state === "complete") return { entry_id: row.id, state: "complete", replayed: true };
        const payload = state.objects.get(row.key);
        if (!payload || payload.length !== row.size) throw new Error("UPLOADED_OBJECT_SIZE_MISMATCH");
        let replaced;
        if (row.replacement) {
          replaced = state.entries.get(row.replacement.entryId);
          if (!replaced || replaced.kind !== "note" || replaced.state !== "active" || Number(replaced.revision) !== row.replacement.expectedRevision) throw new Error("REVISION_CONFLICT");
        }
        row.state = "complete";
        const meta = Buffer.from(row.meta, "base64"); const wrapped = Buffer.from(row.wrapped, "base64");
        const accounted = row.size + meta.length + wrapped.length;
        state.reserved -= accounted; state.committed += accounted;
        state.entries.set(row.id, { id: row.id, folder_id: null, kind: row.kind, storage_key: row.key, plaintext_bytes: String(row.plaintext),
          ciphertext_bytes: String(row.size), accounted_bytes: String(accounted), encrypted_metadata: row.meta, wrapped_data_key: row.wrapped,
          revision: "1", state: "active", created_at: "2026-11-27T00:00:00Z", updated_at: "2026-11-27T00:00:00Z" });
        if (replaced) { replaced.state = "deleting"; replaced.revision = String(Number(replaced.revision) + 1); }
        return { entry_id: row.id, state: "complete", replayed: false };
      }
      if (name === "list_vault_entries") return [...state.entries.values()].filter(row => row.state !== "deleting");
      if (name === "list_vault_folders") return [];
      if (name === "set_vault_quota") { state.quota = args.p_quota_bytes; return { quota_bytes: state.quota }; }
      if (name === "update_vault_entry") return { entry_id: args.p_entry_id, revision: args.p_expected_revision + 1 };
      if (name === "finish_delete_vault_entry") {
        const row = state.entries.get(args.p_entry_id);
        if (row && state.objects.has(row.storage_key)) throw new Error("STORAGE_DELETE_NOT_CONFIRMED");
        if (row) { state.committed -= Number(row.accounted_bytes); state.entries.delete(args.p_entry_id); }
        return { state: "deleted" };
      }
      throw new Error(`unexpected RPC ${name}`);
    },
    async upload(key, bytes) {
      if (state.uploadFailure === "before") { state.uploadFailure = "none"; throw new Error("upload network failure"); }
      state.objects.set(key, bytes.slice());
      if (state.uploadFailure === "after") { state.uploadFailure = "none"; throw new Error("upload response lost"); }
    },
    async download(key) { const found = [...state.entries.values()].find(row => row.storage_key === key); if (!found) throw new Error("missing"); return state.objects.get(key).slice(); },
    async remove(keys) { for (const key of keys) state.objects.delete(key); },
  };
  return backend;
}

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
