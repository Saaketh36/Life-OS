import {
  createVaultKeys,
  bytesToHex,
  decryptVaultEntry,
  decryptVaultFolderName,
  decryptVaultMetadata,
  encryptVaultEntry,
  encryptVaultFolderName,
  encryptVaultMetadata,
  assertVaultKey,
  rewrapVaultKeys,
  toBase64,
  type CreatedVaultKeys,
  type VaultCryptoPort,
  type VaultKeyEnvelope,
  unlockVaultWithPassphrase,
  unlockVaultWithRecoveryKey,
  wipeVaultKey,
} from "../domain/vaultCryptoProtocol.ts";
import { decodeUtf8, encodeUtf8 } from "../domain/utf8.ts";
import { withVaultSetupTiming, type VaultSetupProgressStage } from "../domain/vaultSetupDiagnostics.ts";
import {
  MAX_VAULT_QUOTA_BYTES,
  VAULT_ACTIVITY_LIMIT,
  isVaultUuid,
  parseVaultActivity,
  parseVaultEntries,
  parseVaultEntryMetadata,
  parseVaultEnvelope,
  parseVaultFolders,
  parseVaultUsage,
  type VaultEntryMetadata,
  type VaultEntryRow,
  type VaultFolderRow,
  type VaultUsage,
} from "../domain/vaultContract.ts";
import { MAX_VAULT_FILE_BYTES, preflightVaultFile, type VaultMimeType } from "../domain/filePreflight.ts";
import {
  parseVaultBackupManifestBytes, serializeVaultBackupManifest, VAULT_BACKUP_MANIFEST_NAME,
  VAULT_BACKUP_MAX_ENTRIES, VAULT_BACKUP_MAX_FOLDERS, type VaultBackupEntry,
} from "../domain/vaultBackupContract.ts";
import type { VaultActionScope } from "../domain/vaultActionScope.ts";

export const VAULT_BACKUP_PROOF_NAME = "lifeos-vault-backup.proof";
type PendingUnlockSecrets = { ownerId: string; expectedRevision: number; envelope: VaultKeyEnvelope; recoveryKey: string };

export type VaultBackend = {
  currentUserId(): Promise<string | null>;
  randomUUID(): string;
  rpc(name: string, args?: Record<string, unknown>): Promise<unknown>;
  upload(storageKey: string, ciphertext: Uint8Array): Promise<void>;
  download(storageKey: string): Promise<Uint8Array>;
  remove(storageKeys: string[]): Promise<void>;
  reservationState(entryId: string): Promise<"pending" | "complete" | "deleting" | "cancelled" | null>;
  isActiveEntry(entryId: string): Promise<boolean>;
};

export type PreparedVaultItem = {
  ownerId: string;
  entryId: string;
  operationId: string;
  kind: "document" | "note";
  folderId: string | null;
  plaintextBytes: number;
  metadata: VaultEntryMetadata;
  encryptedPayload: Uint8Array;
  encryptedMetadata: Uint8Array;
  wrappedDataKey: Uint8Array;
  replacement?: { entryId: string; expectedRevision: number };
};

export type UnlockedVaultEntry = { row: VaultEntryRow; metadata: VaultEntryMetadata; plaintext: Uint8Array };
export type UnlockedVaultFolder = { id: string; parentId: string | null; name: string; revision: number; archived: boolean };

export class VaultActionError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.name = "VaultActionError";
    this.code = code;
  }
}

// Translate only known protocol failures. Never pass native error text to the UI.
async function unlockKey(request: Promise<Uint8Array>): Promise<Uint8Array> {
  try {
    return await request;
  } catch (error) {
    if (error instanceof Error && (error.message === "VAULT_UNLOCK_FAILED" || error.message === "VAULT_RECOVERY_FAILED")) {
      throw new VaultActionError(error.message);
    }
    throw error;
  }
}

function sameVaultEnvelope(left: VaultKeyEnvelope, right: VaultKeyEnvelope): boolean {
  return left.version === right.version && left.kdf === right.kdf && left.iterations === right.iterations
    && left.salt === right.salt && left.passphraseWrap === right.passphraseWrap && left.recoveryWrap === right.recoveryWrap;
}

function responseObject(value: unknown, operation: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new VaultActionError(`${operation}_INVALID_RESPONSE`);
  return value as Record<string, unknown>;
}

function safeMetadata(metadata: VaultEntryMetadata, kind: "document" | "note"): Uint8Array {
  if (metadata.version !== 1 || metadata.title.trim().length < 1 || metadata.title.length > 120
    || (metadata.favourite !== undefined && typeof metadata.favourite !== "boolean")
    || /[\u0000-\u001f\u007f]/.test(metadata.title) || metadata.tags.length > 30
    || metadata.tags.some(tag => !tag.trim() || tag.length > 40 || /[\u0000-\u001f\u007f]/.test(tag))) throw new VaultActionError("INVALID_VAULT_METADATA");
  if (kind === "document" && (!metadata.fileName || !["application/pdf", "image/jpeg", "image/png"].includes(metadata.mimeType))) throw new VaultActionError("INVALID_VAULT_METADATA");
  if (kind === "note" && (metadata.fileName !== null || metadata.mimeType !== "text/plain")) throw new VaultActionError("INVALID_VAULT_METADATA");
  if (metadata.fileName !== null && (metadata.fileName.length > 255 || /[\u0000-\u001f\u007f]/.test(metadata.fileName))) throw new VaultActionError("INVALID_VAULT_METADATA");
  if (metadata.category !== null && (metadata.category.length > 80 || /[\u0000-\u001f\u007f]/.test(metadata.category))) throw new VaultActionError("INVALID_VAULT_METADATA");
  if (metadata.expiryDate !== null) {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(metadata.expiryDate) ? new Date(`${metadata.expiryDate}T00:00:00Z`) : null;
    if (!date || !Number.isFinite(date.getTime()) || date.toISOString().slice(0,10) !== metadata.expiryDate) throw new VaultActionError("INVALID_VAULT_METADATA");
  }
  const encoded = encodeUtf8(JSON.stringify({ ...metadata, title: metadata.title.trim(), tags: metadata.tags.map(tag => tag.trim()) }));
  if (encoded.length < 1 || encoded.length > 16_384) { encoded.fill(0); throw new VaultActionError("VAULT_METADATA_TOO_LARGE"); }
  return encoded;
}

function ensureOwner(current: string | null, expected?: string): string {
  if (!current) throw new VaultActionError("AUTH_REQUIRED");
  if (expected && current.toLowerCase() !== expected.toLowerCase()) throw new VaultActionError("VAULT_OWNER_CHANGED");
  return current.toLowerCase();
}

function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  return left.length === right.length && left.every((byte, index) => byte === right[index]);
}

// Native key import and GCM operations allocate resources per request. Finish
// the current batch, including each plaintext cleanup, before returning an error.
async function readMetadataBatches<T, U>(rows: T[], read: (row: T) => Promise<U>): Promise<U[]> {
  const output: U[] = [];
  const limit = 16;
  for (let start = 0; start < rows.length; start += limit) {
    const batch = await Promise.allSettled(rows.slice(start, start + limit).map(read));
    for (const result of batch) {
      if (result.status === "rejected") throw result.reason;
      output.push(result.value);
    }
  }
  return output;
}

export function createVaultService(backend: VaultBackend, crypto: VaultCryptoPort) {
  async function owner(expected?: string) { return ensureOwner(await backend.currentUserId(), expected); }

  async function loadActivity(ownerId: string, masterKey: Uint8Array, action: VaultActionScope) {
    await owner(ownerId);
    action.assertActive();
    assertVaultKey(masterKey);
    const value = await backend.rpc("get_vault_audit", { p_limit: VAULT_ACTIVITY_LIMIT });
    await owner(ownerId);
    action.assertActive();
    assertVaultKey(masterKey);
    return parseVaultActivity(value);
  }

  async function backupProof(ownerId: string, masterKey: Uint8Array, manifest: Uint8Array, proof?: Uint8Array) {
    assertVaultKey(masterKey);
    const digest = crypto.digestSha256(manifest);
    const aad = encodeUtf8(`lifeos:vault:backup-manifest:v1:${ownerId}`);
    try {
      if (!proof) return await crypto.encryptAes256Gcm(masterKey, digest, aad);
      if (proof.length !== 60) throw new VaultActionError("VAULT_BACKUP_PROOF_INVALID");
      let authenticated: Uint8Array | undefined;
      try {
        authenticated = await crypto.decryptAes256Gcm(masterKey, proof, aad);
        if (!sameBytes(authenticated, digest)) {
          throw new VaultActionError("VAULT_BACKUP_PROOF_INVALID");
        }
        return;
      } catch { throw new VaultActionError("VAULT_BACKUP_PROOF_INVALID"); }
      finally { authenticated?.fill(0); }
    } finally { digest.fill(0); }
  }

  function restoredEntryId(ownerId: string, entryId: string, attempt: number): string {
    const hash = crypto.digestSha256(encodeUtf8(`lifeos:vault:restored-entry:v1:${ownerId}:${entryId}:${attempt}`));
    hash[6] = (hash[6] & 0x0f) | 0x80;
    hash[8] = (hash[8] & 0x3f) | 0x80;
    const value = bytesToHex(hash.subarray(0, 16));
    hash.fill(0);
    return `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20)}`;
  }

  async function reconcileUploads(ownerId: string): Promise<number> {
    await owner(ownerId);
    const value = await backend.rpc("reconcile_vault_uploads");
    if (!Array.isArray(value)) throw new VaultActionError("VAULT_CLEANUP_INVALID_RESPONSE");
    // Reject the entire batch before touching Storage, including conflicting instructions.
    const seen = new Set<string>();
    const pending = value.map(raw => {
      const item = responseObject(raw, "reconcile_vault_uploads");
      const entryId = typeof item.entry_id === "string" ? item.entry_id.toLowerCase() : "";
      const storageKey = `${ownerId}/${entryId}`;
      if (!isVaultUuid(entryId) || seen.has(entryId) || item.state !== "deleting" ||
          item.storage_key !== storageKey || (item.operation !== "entry_delete" && item.operation !== "upload_cancel")) {
        throw new VaultActionError("VAULT_CLEANUP_INVALID_RESPONSE");
      }
      seen.add(entryId);
      return { entryId, storageKey, operation: item.operation };
    });
    for (const { entryId, storageKey, operation } of pending) {
      await owner(ownerId);
      await backend.remove([storageKey]);
      if (operation === "entry_delete") {
        const result = responseObject(await backend.rpc("finish_delete_vault_entry", { p_entry_id: entryId }), "finish_delete_vault_entry");
        if (result.state !== "deleted") throw new VaultActionError("VAULT_CLEANUP_NOT_CONFIRMED");
      } else {
        const result = responseObject(await backend.rpc("finish_cancel_vault_upload", { p_entry_id: entryId }), "finish_cancel_vault_upload");
        if (result.state !== "cancelled") throw new VaultActionError("VAULT_CLEANUP_NOT_CONFIRMED");
      }
    }
    return pending.length;
  }

  async function readBootstrap(): Promise<{ ownerId: string; configured: boolean; envelope: VaultKeyEnvelope | null; envelopeRevision: number; usage: VaultUsage; cleanupPending: boolean }> {
    const ownerId = await owner();
    let cleanupPending = false;
    try { await reconcileUploads(ownerId); } catch { cleanupPending = true; }
    const [envelopeValue, usageValue] = await Promise.all([backend.rpc("get_vault_envelope"), backend.rpc("get_vault_usage")]);
    const usage = parseVaultUsage(usageValue);
    if (envelopeValue === null) {
      if (usage.configured) throw new VaultActionError("VAULT_STATE_INCONSISTENT");
      return { ownerId, configured: false, envelope: null, envelopeRevision: 0, usage, cleanupPending };
    }
    const parsed = parseVaultEnvelope(envelopeValue);
    if (!usage.configured) throw new VaultActionError("VAULT_STATE_INCONSISTENT");
    return { ownerId, configured: true, envelope: parsed.envelope, envelopeRevision: parsed.revision, usage, cleanupPending };
  }

  async function initialize(
    passphrase: string,
    expectedOwner?: string,
    action?: VaultActionScope,
    onProgress?: (stage: VaultSetupProgressStage) => void,
  ): Promise<CreatedVaultKeys> {
    const ownerId = await withVaultSetupTiming("owner_check", () => owner(expectedOwner), onProgress);
    action?.assertActive();
    const created = await createVaultKeys(ownerId, passphrase, crypto, onProgress, action?.assertActive);
    try {
      action?.assertActive();
      await withVaultSetupTiming("owner_recheck", () => owner(ownerId), onProgress);
      action?.assertActive();
      try {
        await withVaultSetupTiming("initialize_rpc", () => backend.rpc("initialize_vault", {
          p_salt: created.envelope.salt,
          p_passphrase_wrap: created.envelope.passphraseWrap,
          p_recovery_wrap: created.envelope.recoveryWrap,
        }), onProgress);
      } catch (rpcError) {
        // A client timeout can race a successful, atomic RPC commit. Reconcile only by
        // reading back this exact envelope; never treat a different setup as ours.
        let committed = false;
        try {
          action?.assertActive();
          const currentOwner = await withVaultSetupTiming("owner_recheck", () => owner(ownerId), onProgress);
          if (currentOwner === ownerId) {
            const envelopeValue = await withVaultSetupTiming("setup_commit_reconciliation",
              () => backend.rpc("get_vault_envelope"), onProgress);
            if (envelopeValue !== null) {
              const stored = parseVaultEnvelope(envelopeValue).envelope;
              committed = sameVaultEnvelope(stored, created.envelope);
            }
          }
        } catch { /* Preserve the original RPC failure and key cleanup path. */ }
        if (!committed) throw rpcError;
      }
      return created;
    } catch (error) {
      wipeVaultKey(created.masterKey);
      throw error;
    }
  }

  async function unlock(passphrase: string, expectedOwner?: string, action?: VaultActionScope): Promise<{ ownerId: string; key: Uint8Array; envelopeRevision: number }> {
    const state = await readBootstrap();
    ensureOwner(state.ownerId, expectedOwner);
    action?.assertActive();
    if (!state.envelope) throw new VaultActionError("VAULT_NOT_INITIALIZED");
    const key = await unlockKey(unlockVaultWithPassphrase(state.ownerId, passphrase, state.envelope, crypto));
    return { ownerId: state.ownerId, key, envelopeRevision: state.envelopeRevision };
  }

  async function recover(recoveryKey: string, expectedOwner?: string, action?: VaultActionScope): Promise<{ ownerId: string; key: Uint8Array; envelopeRevision: number }> {
    const state = await readBootstrap();
    ensureOwner(state.ownerId, expectedOwner);
    action?.assertActive();
    if (!state.envelope) throw new VaultActionError("VAULT_NOT_INITIALIZED");
    const key = await unlockKey(unlockVaultWithRecoveryKey(state.ownerId, recoveryKey, state.envelope, crypto));
    return { ownerId: state.ownerId, key, envelopeRevision: state.envelopeRevision };
  }

  async function prepareUnlockSecrets(ownerId: string, masterKey: Uint8Array, passphrase: string, action: VaultActionScope): Promise<PendingUnlockSecrets> {
    const state = await readBootstrap();
    if (state.ownerId !== ownerId || !state.envelope) throw new VaultActionError("VAULT_OWNER_CHANGED");
    action.assertActive();
    const rewrapped = await rewrapVaultKeys(ownerId, masterKey, passphrase, crypto);
    try {
      return { ownerId, expectedRevision: state.envelopeRevision, recoveryKey: rewrapped.recoveryKey, envelope: rewrapped.envelope };
    } finally { wipeVaultKey(rewrapped.masterKey); }
  }

  async function commitUnlockSecrets(pending: PendingUnlockSecrets, action: VaultActionScope) {
    const state = await readBootstrap();
    if (state.ownerId !== pending.ownerId || !state.envelope) throw new VaultActionError("VAULT_OWNER_CHANGED");
    action.assertActive();
    const expected = pending.expectedRevision;
    const envelope = pending.envelope;
    if (state.envelopeRevision === expected + 1 && state.envelope.salt === envelope.salt
      && state.envelope.passphraseWrap === envelope.passphraseWrap && state.envelope.recoveryWrap === envelope.recoveryWrap) return;
    if (state.envelopeRevision !== expected) throw new VaultActionError("REVISION_CONFLICT");
    await backend.rpc("update_vault_envelope", { p_expected_revision: expected, p_salt: envelope.salt,
      p_passphrase_wrap: envelope.passphraseWrap, p_recovery_wrap: envelope.recoveryWrap });
  }

  async function createEncryptedBackup(ownerId: string, masterKey: Uint8Array,
    writeArtifact: (name: string, bytes: Uint8Array, mimeType: string) => Promise<void>, action?: VaultActionScope): Promise<number> {
    await owner(ownerId);
    assertVaultKey(masterKey);
    const state = await readBootstrap();
    if (!state.envelope || state.ownerId !== ownerId) throw new VaultActionError("VAULT_NOT_INITIALIZED");
    const loaded = await loadItems(ownerId, masterKey);
    const entryRows = parseVaultEntries(await backend.rpc("list_vault_entries"), ownerId);
    const folderRows = parseVaultFolders(await backend.rpc("list_vault_folders"));
    if (entryRows.length > VAULT_BACKUP_MAX_ENTRIES || folderRows.length > VAULT_BACKUP_MAX_FOLDERS) throw new VaultActionError("VAULT_BACKUP_CAPACITY");
    if (entryRows.length !== loaded.entries.length || folderRows.length !== loaded.folders.length) throw new VaultActionError("VAULT_BACKUP_SNAPSHOT_CHANGED");
    const loadedFolders = new Map(loaded.folders.map(folder => [folder.id, folder]));
    if (folderRows.some(row => {
      const prior = loadedFolders.get(row.id);
      return !prior || prior.parentId !== row.parentId || prior.revision !== row.revision || prior.archived !== row.archived;
    })) throw new VaultActionError("VAULT_BACKUP_SNAPSHOT_CHANGED");
    const loadedRows = new Map(loaded.entries.map(item => [item.row.id, item.row]));
    const backupEntries: VaultBackupEntry[] = [];
    for (const row of entryRows) {
      await owner(ownerId);
      action?.assertActive();
      const prior = loadedRows.get(row.id);
      if (!prior || prior.revision !== row.revision || prior.ciphertextBytes !== row.ciphertextBytes
        || !sameBytes(prior.encryptedMetadata, row.encryptedMetadata)
        || !sameBytes(prior.wrappedDataKey, row.wrappedDataKey)) throw new VaultActionError("VAULT_BACKUP_SNAPSHOT_CHANGED");
      const payload = await backend.download(row.storageKey);
      try {
        if (payload.length !== row.ciphertextBytes) throw new VaultActionError("VAULT_CIPHERTEXT_SIZE_MISMATCH");
        const decrypted = await decryptVaultEntry(ownerId, row.id, masterKey,
          { payload, metadata: row.encryptedMetadata, wrappedEntryKey: row.wrappedDataKey }, crypto);
        try {
          if (decrypted.plaintext.length !== row.plaintextBytes) throw new VaultActionError("VAULT_PLAINTEXT_SIZE_MISMATCH");
        } finally { decrypted.plaintext.fill(0); decrypted.metadataJson.fill(0); }
        action?.assertActive();
        const hash = crypto.digestSha256(payload);
        const sha256 = bytesToHex(hash);
        hash.fill(0);
        const blobFile = `${row.id}.bin`;
        await writeArtifact(blobFile, payload, "application/octet-stream");
        backupEntries.push({ ...row, blobFile, sha256 });
      } finally { payload.fill(0); }
    }
    const latestEnvelope = parseVaultEnvelope(await backend.rpc("get_vault_envelope"));
    if (latestEnvelope.revision !== state.envelopeRevision || latestEnvelope.envelope.salt !== state.envelope.salt
      || latestEnvelope.envelope.passphraseWrap !== state.envelope.passphraseWrap || latestEnvelope.envelope.recoveryWrap !== state.envelope.recoveryWrap) {
      throw new VaultActionError("VAULT_BACKUP_SNAPSHOT_CHANGED");
    }
    const envelope = { ...state.envelope, revision: state.envelopeRevision };
    const manifest = serializeVaultBackupManifest({ ownerId, createdAt: new Date().toISOString(), envelope, entries: backupEntries, folders: folderRows });
    try {
      const proof = await backupProof(ownerId, masterKey, manifest);
      if (!proof) throw new VaultActionError("VAULT_BACKUP_PROOF_INVALID");
      try {
        action?.assertActive();
        await writeArtifact(VAULT_BACKUP_MANIFEST_NAME, manifest, "application/json");
        action?.assertActive();
        await writeArtifact(VAULT_BACKUP_PROOF_NAME, proof, "application/octet-stream");
      } finally { proof.fill(0); }
    }
    finally { manifest.fill(0); }
    return backupEntries.length;
  }

  async function unlockBackup(ownerId: string, manifestBytes: Uint8Array,
    proof: { kind: "passphrase"; value: string } | { kind: "recovery"; value: string }): Promise<Uint8Array> {
    await owner(ownerId);
    const manifest = parseVaultBackupManifestBytes(manifestBytes, ownerId);
    try {
      return proof.kind === "passphrase"
        ? await unlockVaultWithPassphrase(ownerId, proof.value, manifest.envelope, crypto)
        : await unlockVaultWithRecoveryKey(ownerId, proof.value, manifest.envelope, crypto);
    } catch { throw new VaultActionError("VAULT_BACKUP_UNLOCK_FAILED"); }
  }

  async function restoreEncryptedBackup(ownerId: string, masterKey: Uint8Array,
    manifestBytes: Uint8Array, unlockProof: { kind: "passphrase"; value: string } | { kind: "recovery"; value: string },
    readArtifact: (name: string) => Promise<Uint8Array>, action?: VaultActionScope): Promise<{ restoredEntries: number; restoredFolders: number; alreadyPresent: number }> {
    await owner(ownerId);
    assertVaultKey(masterKey);
    const manifest = parseVaultBackupManifestBytes(manifestBytes, ownerId);
    const backupKey = await unlockBackup(ownerId, manifestBytes, unlockProof);
    const currentMatchesBackup = backupKey.every((value, index) => value === masterKey[index]);
    wipeVaultKey(backupKey);
    if (!currentMatchesBackup) throw new VaultActionError("VAULT_BACKUP_KEY_MISMATCH");
    action?.assertActive();
    const proof = await readArtifact(VAULT_BACKUP_PROOF_NAME);
    try { await backupProof(ownerId, masterKey, manifestBytes, proof); }
    finally { proof.fill(0); }

    // Validate every local ciphertext and its authenticated metadata before making
    // any server-side changes. Only one plaintext and one ciphertext are resident at a time.
    for (const entry of manifest.entries) {
      await owner(ownerId);
      action?.assertActive();
      const payload = await readArtifact(entry.blobFile);
      try {
        if (payload.length !== entry.ciphertextBytes) throw new VaultActionError("VAULT_BACKUP_FILE_SIZE_MISMATCH");
        const hash = crypto.digestSha256(payload);
        const matches = bytesToHex(hash) === entry.sha256;
        hash.fill(0);
        if (!matches) throw new VaultActionError("VAULT_BACKUP_CHECKSUM_MISMATCH");
        const decrypted = await decryptVaultEntry(ownerId, entry.id, masterKey,
          { payload, metadata: entry.encryptedMetadata, wrappedEntryKey: entry.wrappedDataKey }, crypto);
        try {
          if (decrypted.plaintext.length !== entry.plaintextBytes) throw new VaultActionError("VAULT_BACKUP_PLAINTEXT_SIZE_MISMATCH");
          const metadata = parseVaultEntryMetadata(decrypted.metadataJson, entry.kind);
          if (entry.kind === "document") {
            const checked = preflightVaultFile({ filename: metadata.fileName, mimeType: metadata.mimeType as VaultMimeType,
              sizeBytes: decrypted.plaintext.length, prefix: decrypted.plaintext.subarray(0, 1024) });
            if (!checked.ok) throw new VaultActionError("VAULT_BACKUP_DOCUMENT_INVALID");
          } else decodeUtf8(decrypted.plaintext);
        } finally { decrypted.plaintext.fill(0); decrypted.metadataJson.fill(0); }
      } finally { payload.fill(0); }
    }
    for (const folder of manifest.folders) {
      const name = await decryptVaultFolderName(ownerId, folder.id, masterKey, folder.encryptedName, crypto);
      if (!name) throw new VaultActionError("VAULT_BACKUP_FOLDER_INVALID");
    }

    const state = await readBootstrap();
    const current = await loadItems(ownerId, masterKey);
    const currentFolders = new Map(current.folders.map(folder => [folder.id, folder]));
    for (const folder of manifest.folders) {
      const existing = currentFolders.get(folder.id);
      if (!existing) continue;
      const name = await decryptVaultFolderName(ownerId, folder.id, masterKey, folder.encryptedName, crypto);
      const resumableArchive = folder.archived && !existing.archived && existing.revision === 1 && sameBytes(existing.encryptedName, folder.encryptedName);
      if (existing.parentId !== folder.parentId || existing.name !== name || (existing.archived !== folder.archived && !resumableArchive)) throw new VaultActionError("VAULT_BACKUP_FOLDER_CONFLICT");
    }
    const currentRows = new Map(current.entries.map(item => [item.row.id, item.row]));
    for (const entry of manifest.entries) {
      const existing = currentRows.get(entry.id);
      if (!existing) continue;
      if (existing.folderId !== entry.folderId || existing.kind !== entry.kind || existing.ciphertextBytes !== entry.ciphertextBytes
        || !sameBytes(existing.encryptedMetadata, entry.encryptedMetadata)
        || !sameBytes(existing.wrappedDataKey, entry.wrappedDataKey)) throw new VaultActionError("VAULT_BACKUP_ENTRY_CONFLICT");
      const stored = await backend.download(existing.storageKey);
      try {
        const digest = crypto.digestSha256(stored);
        const matches = stored.length === existing.ciphertextBytes && bytesToHex(digest) === entry.sha256;
        digest.fill(0);
        if (!matches) throw new VaultActionError("VAULT_BACKUP_ENTRY_CONFLICT");
      } finally { stored.fill(0); }
    }
    action?.assertActive();
    if (!state.configured) {
      const initialized = await backend.rpc("initialize_vault", { p_salt: manifest.envelope.salt,
        p_passphrase_wrap: manifest.envelope.passphraseWrap, p_recovery_wrap: manifest.envelope.recoveryWrap });
      responseObject(initialized, "initialize_vault");
    }
    const folderMap = new Map(current.folders.map(folder => [folder.id, folder]));
    const pendingFolders = [...manifest.folders];
    const folderOrder: typeof pendingFolders = [];
    while (pendingFolders.length) {
      let advanced = false;
      for (let index = pendingFolders.length - 1; index >= 0; index -= 1) {
        const row = pendingFolders[index];
        if (row.parentId && !folderMap.has(row.parentId)) continue;
        const existing = folderMap.get(row.id);
        const name = await decryptVaultFolderName(ownerId, row.id, masterKey, row.encryptedName, crypto);
        if (existing) {
          const resumableArchive = row.archived && !existing.archived && existing.revision === 1 && sameBytes(existing.encryptedName, row.encryptedName);
          if (existing.parentId !== row.parentId || existing.name !== name || (existing.archived !== row.archived && !resumableArchive)) throw new VaultActionError("VAULT_BACKUP_FOLDER_CONFLICT");
        } else {
          action?.assertActive();
          const created = responseObject(await backend.rpc("create_vault_folder", { p_folder_id: row.id, p_parent_id: row.parentId,
            p_encrypted_name: toBase64(row.encryptedName) }), "create_vault_folder");
          if (created.id !== row.id) throw new VaultActionError("VAULT_BACKUP_FOLDER_NOT_CONFIRMED");
          const restored = { ...row, name, revision: 1, archived: false };
          folderMap.set(row.id, restored);
        }
        folderOrder.push(row);
        pendingFolders.splice(index, 1);
        advanced = true;
      }
      if (!advanced) throw new VaultActionError("VAULT_BACKUP_FOLDER_GRAPH_INVALID");
    }
    const archiveDepth = (parentId: string | null): number => parentId === null ? 0 : 1 + archiveDepth(folderMap.get(parentId)?.parentId ?? null);
    for (const row of folderOrder.sort((left, right) => archiveDepth(right.parentId) - archiveDepth(left.parentId))) {
      if (!row.archived || folderMap.get(row.id)?.archived) continue;
      const folder = folderMap.get(row.id);
      if (!folder) throw new VaultActionError("VAULT_BACKUP_FOLDER_GRAPH_INVALID");
      action?.assertActive();
      await backend.rpc("update_vault_folder", { p_folder_id: row.id, p_expected_revision: folder.revision,
        p_parent_id: row.parentId, p_encrypted_name: toBase64(row.encryptedName), p_archived: true });
      folderMap.set(row.id, { ...folder, archived: true, revision: folder.revision + 1 });
    }

    let restoredEntries = 0;
    let alreadyPresent = 0;
    for (const entry of manifest.entries) {
      await owner(ownerId);
      action?.assertActive();
      const existing = currentRows.get(entry.id);
      if (existing) {
        alreadyPresent += 1;
        continue;
      }
      const payload = await readArtifact(entry.blobFile);
      try {
        const hash = crypto.digestSha256(payload);
        const matches = payload.length === entry.ciphertextBytes && bytesToHex(hash) === entry.sha256;
        hash.fill(0);
        if (!matches) throw new VaultActionError("VAULT_BACKUP_CHECKSUM_MISMATCH");
        const decrypted = await decryptVaultEntry(ownerId, entry.id, masterKey,
          { payload, metadata: entry.encryptedMetadata, wrappedEntryKey: entry.wrappedDataKey }, crypto);
        try {
          const metadata = parseVaultEntryMetadata(decrypted.metadataJson, entry.kind);
          const originalState = await backend.reservationState(entry.id);
          if (originalState === "deleting") throw new VaultActionError("VAULT_BACKUP_RESTORE_PENDING");
          let targetId = entry.id;
          let alreadyRestored = false;
          if (originalState === "complete" || originalState === "cancelled") {
            if (originalState === "complete" && await backend.isActiveEntry(targetId)) throw new VaultActionError("VAULT_BACKUP_RESTORE_PENDING");
            for (let attempt = 1; ; attempt += 1) {
              if (attempt > 100) throw new VaultActionError("VAULT_BACKUP_RESTORE_HISTORY_LIMIT");
              targetId = restoredEntryId(ownerId, entry.id, attempt);
              const currentAlias = currentRows.get(targetId);
              if (currentAlias) {
                const oldPayload = await backend.download(currentAlias.storageKey);
                try {
                  const previous = await decryptVaultEntry(ownerId, targetId, masterKey, {
                    payload: oldPayload, metadata: currentAlias.encryptedMetadata, wrappedEntryKey: currentAlias.wrappedDataKey,
                  }, crypto);
                  try {
                    if (currentAlias.folderId !== entry.folderId || currentAlias.kind !== entry.kind
                      || !sameBytes(previous.plaintext, decrypted.plaintext) || !sameBytes(previous.metadataJson, decrypted.metadataJson)) {
                      throw new VaultActionError("VAULT_BACKUP_ENTRY_CONFLICT");
                    }
                  } finally { previous.plaintext.fill(0); previous.metadataJson.fill(0); }
                } finally { oldPayload.fill(0); }
                alreadyRestored = true;
                break;
              }
              const aliasState = await backend.reservationState(targetId);
              if (aliasState === null) break;
              if (aliasState === "pending" || aliasState === "deleting") throw new VaultActionError("VAULT_BACKUP_RESTORE_PENDING");
              if (aliasState === "complete" && await backend.isActiveEntry(targetId)) throw new VaultActionError("VAULT_BACKUP_RESTORE_PENDING");
            }
          }
          if (alreadyRestored) { alreadyPresent += 1; continue; }
          action?.assertActive();
          const alias = targetId !== entry.id ? await encryptVaultEntry(ownerId, targetId, masterKey, decrypted.plaintext, decrypted.metadataJson, crypto) : null;
          const prepared: PreparedVaultItem = { ownerId, entryId: targetId, operationId: targetId, kind: entry.kind,
            folderId: entry.folderId, plaintextBytes: entry.plaintextBytes, metadata, encryptedPayload: alias?.payload ?? payload,
            encryptedMetadata: alias?.metadata ?? entry.encryptedMetadata, wrappedDataKey: alias?.wrappedEntryKey ?? entry.wrappedDataKey };
          try { await uploadPrepared(prepared, action); }
          finally { if (alias) wipePreparedItem(prepared); }
          if (!await backend.isActiveEntry(targetId)) throw new VaultActionError("VAULT_BACKUP_RESTORE_PENDING");
          restoredEntries += 1;
        } finally { decrypted.plaintext.fill(0); decrypted.metadataJson.fill(0); }
      } finally { payload.fill(0); }
    }
    return { restoredEntries, restoredFolders: manifest.folders.length, alreadyPresent };
  }

  async function prepareItem(ownerId: string, masterKey: Uint8Array, plaintext: Uint8Array, metadata: VaultEntryMetadata,
    kind: "document" | "note", folderId: string | null): Promise<PreparedVaultItem> {
    let metadataBytes: Uint8Array | undefined;
    try {
      const actualOwner = await owner(ownerId);
      if (!(plaintext instanceof Uint8Array) || plaintext.length < 1 || plaintext.length > MAX_VAULT_FILE_BYTES) throw new VaultActionError("VAULT_FILE_SIZE_LIMIT");
      if (kind === "document") {
        const preflight = preflightVaultFile({ filename: metadata.fileName, mimeType: metadata.mimeType, sizeBytes: plaintext.length, prefix: plaintext.subarray(0, 1024) });
        if (!preflight.ok) throw new VaultActionError(`VAULT_FILE_${preflight.reason.toUpperCase()}`);
      } else if (metadata.mimeType !== "text/plain" || metadata.fileName !== null) throw new VaultActionError("INVALID_VAULT_METADATA");
      const entryId = backend.randomUUID();
      const operationId = backend.randomUUID();
      const normalizedMetadata: VaultEntryMetadata = { ...metadata, title: metadata.title.trim(),
        fileName: metadata.fileName === null ? null : metadata.fileName.split(/[\\/]/).at(-1) ?? "",
        category: metadata.category?.trim() || null, tags: [...new Set(metadata.tags.map(tag => tag.trim()))], updatedAt: new Date().toISOString() };
      metadataBytes = safeMetadata(normalizedMetadata, kind);
      const encrypted = await encryptVaultEntry(actualOwner, entryId, masterKey, plaintext, metadataBytes, crypto);
      return { ownerId: actualOwner, entryId, operationId, kind, folderId, plaintextBytes: plaintext.length,
        metadata: normalizedMetadata, encryptedPayload: encrypted.payload,
        encryptedMetadata: encrypted.metadata, wrappedDataKey: encrypted.wrappedEntryKey };
    } finally {
      metadataBytes?.fill(0);
      plaintext.fill(0);
    }
  }

  async function prepareNoteRevision(ownerId: string, masterKey: Uint8Array, row: VaultEntryRow, plaintext: Uint8Array,
    metadata: VaultEntryMetadata): Promise<PreparedVaultItem> {
    if (row.kind !== "note" || !Number.isSafeInteger(row.revision) || row.revision < 1) {
      plaintext.fill(0);
      throw new VaultActionError("INVALID_VAULT_ENTRY");
    }
    const prepared = await prepareItem(ownerId, masterKey, plaintext, metadata, "note", row.folderId);
    return { ...prepared, replacement: { entryId: row.id, expectedRevision: row.revision } };
  }

  async function uploadPrepared(prepared: PreparedVaultItem, action?: VaultActionScope): Promise<void> {
    const actualOwner = await owner(prepared.ownerId);
    action?.assertActive();
    const reserveOperation = prepared.replacement ? "reserve_vault_note_revision" : "reserve_vault_entry";
    const reservationArgs: Record<string, unknown> = {
      p_entry_id: prepared.entryId, p_operation_id: prepared.operationId, p_kind: prepared.kind,
      p_plaintext_bytes: prepared.plaintextBytes, p_folder_id: prepared.folderId,
      p_encrypted_metadata: toBase64(prepared.encryptedMetadata), p_wrapped_data_key: toBase64(prepared.wrappedDataKey),
    };
    if (prepared.replacement) {
      delete reservationArgs.p_kind;
      reservationArgs.p_existing_entry_id = prepared.replacement.entryId;
      reservationArgs.p_expected_revision = prepared.replacement.expectedRevision;
    }
    const reservationValue = await backend.rpc(reserveOperation, reservationArgs);
    const reservation = responseObject(reservationValue, reserveOperation);
    const expectedCiphertext = prepared.plaintextBytes + 28;
    if (reservation.entry_id !== prepared.entryId || reservation.storage_key !== `${actualOwner}/${prepared.entryId}`
      || Number(reservation.ciphertext_bytes) !== expectedCiphertext || !["pending", "complete"].includes(String(reservation.state))
      || (prepared.replacement && reservation.replacement !== true)) {
      throw new VaultActionError("INVALID_VAULT_RESERVATION");
    }
    if (reservation.state === "complete") return;
    action?.assertActive();
    try {
      await backend.upload(String(reservation.storage_key), prepared.encryptedPayload);
      const completed = responseObject(await backend.rpc("complete_vault_entry", { p_entry_id: prepared.entryId }), "complete_vault_entry");
      if (completed.entry_id !== prepared.entryId || completed.state !== "complete") throw new VaultActionError("VAULT_UPLOAD_NOT_CONFIRMED");
    } catch (uploadError) {
      // An upload response can be lost after Storage has persisted the bytes. Ask
      // the server to verify the exact reserved size before deciding the result.
      try {
        const completed = responseObject(await backend.rpc("complete_vault_entry", { p_entry_id: prepared.entryId }), "complete_vault_entry");
        if (completed.entry_id === prepared.entryId && completed.state === "complete") return;
      } catch { /* Keep the original safe failure; reservation remains charged for retry/cleanup. */ }
      throw uploadError;
    }
  }

  async function loadItems(ownerId: string, masterKey: Uint8Array): Promise<{ entries: Array<{ row: VaultEntryRow; metadata: VaultEntryMetadata }>; folders: Array<UnlockedVaultFolder & Pick<VaultFolderRow, "encryptedName">> }> {
    await owner(ownerId);
    const [entryValue, folderValue] = await Promise.all([backend.rpc("list_vault_entries"), backend.rpc("list_vault_folders")]);
    const rows = parseVaultEntries(entryValue, ownerId);
    const folderRows: VaultFolderRow[] = parseVaultFolders(folderValue);
    const entries = await readMetadataBatches(rows, async row => {
      const plain = await decryptVaultMetadata(ownerId, row.id, masterKey, row.encryptedMetadata, crypto);
      try { return { row, metadata: parseVaultEntryMetadata(plain, row.kind) }; }
      finally { plain.fill(0); }
    });
    const folders = await readMetadataBatches(folderRows, async folder => ({ ...folder,
      name: await decryptVaultFolderName(ownerId, folder.id, masterKey, folder.encryptedName, crypto),
    }));
    return { entries, folders };
  }

  async function openItem(ownerId: string, masterKey: Uint8Array, row: VaultEntryRow): Promise<UnlockedVaultEntry> {
    await owner(ownerId);
    if (row.storageKey !== `${ownerId}/${row.id}`) throw new VaultActionError("INVALID_VAULT_STORAGE_KEY");
    const payload = await backend.download(row.storageKey);
    if (payload.length !== row.ciphertextBytes) { payload.fill(0); throw new VaultActionError("VAULT_CIPHERTEXT_SIZE_MISMATCH"); }
    let result: Awaited<ReturnType<typeof decryptVaultEntry>>;
    try {
      result = await decryptVaultEntry(ownerId, row.id, masterKey,
        { payload, metadata: row.encryptedMetadata, wrappedEntryKey: row.wrappedDataKey }, crypto);
    } finally { payload.fill(0); }
    try {
      const metadata = parseVaultEntryMetadata(result.metadataJson, row.kind);
      if (result.plaintext.length !== row.plaintextBytes) throw new VaultActionError("VAULT_PLAINTEXT_SIZE_MISMATCH");
      if (row.kind === "document") {
        const checked = preflightVaultFile({ filename: metadata.fileName, mimeType: metadata.mimeType as VaultMimeType,
          sizeBytes: result.plaintext.length, prefix: result.plaintext.subarray(0, 1024) });
        if (!checked.ok) throw new VaultActionError("VAULT_DECRYPTED_FILE_INVALID");
      } else decodeUtf8(result.plaintext);
      return { row, metadata, plaintext: result.plaintext };
    } catch (error) {
      result.plaintext.fill(0);
      throw error;
    } finally {
      result.metadataJson.fill(0);
    }
  }

  async function saveMetadata(ownerId: string, masterKey: Uint8Array, row: VaultEntryRow, metadata: VaultEntryMetadata, folderId: string | null) {
    await owner(ownerId);
    const bytes = safeMetadata({ ...metadata, updatedAt: new Date().toISOString() }, row.kind);
    try {
      const ciphertext = await encryptVaultMetadata(ownerId, row.id, masterKey, bytes, crypto);
      try {
        return await backend.rpc("update_vault_entry", { p_entry_id: row.id, p_expected_revision: row.revision,
          p_folder_id: folderId, p_encrypted_metadata: toBase64(ciphertext), p_wrapped_data_key: toBase64(row.wrappedDataKey) });
      } finally { ciphertext.fill(0); }
    } finally { bytes.fill(0); }
  }

  async function createFolder(ownerId: string, masterKey: Uint8Array, name: string, parentId: string | null) {
    await owner(ownerId);
    const folderId = backend.randomUUID();
    const encryptedName = await encryptVaultFolderName(ownerId, folderId, masterKey, name, crypto);
    try { return await backend.rpc("create_vault_folder", { p_folder_id: folderId, p_parent_id: parentId, p_encrypted_name: toBase64(encryptedName) }); }
    finally { encryptedName.fill(0); }
  }

  async function updateFolder(ownerId: string, masterKey: Uint8Array, folder: UnlockedVaultFolder, name: string, parentId: string | null, archived: boolean) {
    await owner(ownerId);
    const encryptedName = await encryptVaultFolderName(ownerId, folder.id, masterKey, name, crypto);
    try { return await backend.rpc("update_vault_folder", { p_folder_id: folder.id, p_expected_revision: folder.revision,
      p_parent_id: parentId, p_encrypted_name: toBase64(encryptedName), p_archived: archived }); }
    finally { encryptedName.fill(0); }
  }

  async function deleteItem(ownerId: string, row: VaultEntryRow): Promise<void> {
    await owner(ownerId);
    const storageKey = ownerId + "/" + row.id;
    if (!isVaultUuid(row.id) || row.storageKey !== storageKey) throw new VaultActionError("VAULT_DELETE_NOT_CONFIRMED");
    const result = responseObject(await backend.rpc("begin_delete_vault_entry", { p_entry_id: row.id, p_expected_revision: row.revision }), "begin_delete_vault_entry");
    if (result.state === "deleted") return;
    if (result.state !== "deleting" || result.storage_key !== storageKey) throw new VaultActionError("VAULT_DELETE_NOT_CONFIRMED");
    await owner(ownerId);
    await backend.remove([storageKey]);
    const finished = responseObject(await backend.rpc("finish_delete_vault_entry", { p_entry_id: row.id }), "finish_delete_vault_entry");
    if (finished.state !== "deleted") throw new VaultActionError("VAULT_DELETE_NOT_CONFIRMED");
  }

  async function cancelUpload(ownerId: string, entryId: string): Promise<void> {
    await owner(ownerId);
    if (!isVaultUuid(entryId)) throw new VaultActionError("VAULT_CLEANUP_NOT_CONFIRMED");
    const result = responseObject(await backend.rpc("cancel_vault_upload", { p_entry_id: entryId }), "cancel_vault_upload");
    if (result.state === "cancelled") return;
    if (result.state !== "deleting" || result.storage_key !== `${ownerId}/${entryId}`) throw new VaultActionError("VAULT_CLEANUP_NOT_CONFIRMED");
    await owner(ownerId);
    await backend.remove([String(result.storage_key)]);
    const finished = responseObject(await backend.rpc("finish_cancel_vault_upload", { p_entry_id: entryId }), "finish_cancel_vault_upload");
    if (finished.state !== "cancelled") throw new VaultActionError("VAULT_CLEANUP_NOT_CONFIRMED");
  }

  async function setQuota(ownerId: string, quotaBytes: number) {
    await owner(ownerId);
    if (!Number.isSafeInteger(quotaBytes) || quotaBytes < 1 || quotaBytes > MAX_VAULT_QUOTA_BYTES) throw new VaultActionError("INVALID_VAULT_QUOTA");
    return backend.rpc("set_vault_quota", { p_quota_bytes: quotaBytes });
  }

  function wipePreparedItem(prepared: PreparedVaultItem | null | undefined) {
    prepared?.encryptedPayload.fill(0);
    prepared?.encryptedMetadata.fill(0);
    prepared?.wrappedDataKey.fill(0);
  }

  return { readBootstrap, initialize, unlock, recover, unlockBackup, prepareItem, uploadPrepared, loadItems, loadActivity, openItem, saveMetadata,
    prepareNoteRevision,
    createFolder, updateFolder, deleteItem, cancelUpload, reconcileUploads, setQuota, prepareUnlockSecrets, commitUnlockSecrets,
    createEncryptedBackup, restoreEncryptedBackup, wipePreparedItem };
}
