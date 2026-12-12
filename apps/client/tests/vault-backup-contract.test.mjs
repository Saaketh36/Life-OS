import test from "node:test";
import assert from "node:assert/strict";
import { parseVaultBackupManifest, parseVaultBackupManifestBytes, serializeVaultBackupManifest } from "../src/features/vault/domain/vaultBackupContract.ts";
import { toBase64 } from "../src/features/vault/domain/vaultCryptoProtocol.ts";

const OWNER = "123e4567-e89b-42d3-a456-426614174000";
const ENTRY = "223e4567-e89b-42d3-a456-426614174001";
const FOLDER = "323e4567-e89b-42d3-a456-426614174001";
const ENVELOPE = { version: 1, kdf: "pbkdf2-sha256", iterations: 600000,
  salt: toBase64(new Uint8Array(16)), passphraseWrap: toBase64(new Uint8Array(60)), recoveryWrap: toBase64(new Uint8Array(60)), revision: 1 };

function entry(folder = null) {
  return { id: ENTRY, folder_id: folder, kind: "note", storage_key: `${OWNER}/${ENTRY}`, plaintext_bytes: "3",
    ciphertext_bytes: "31", accounted_bytes: "120", encrypted_metadata: toBase64(new Uint8Array(29)),
    wrapped_data_key: toBase64(new Uint8Array(60)), revision: "1", created_at: "2026-11-27T00:00:00Z",
    updated_at: "2026-11-27T00:00:00Z", blobFile: `${ENTRY}.bin`, sha256: "a".repeat(64) };
}

function manifest() {
  return { format: "lifeos-vault-backup", version: 1, ownerId: OWNER, createdAt: "2026-11-27T00:00:00.000Z",
    envelope: ENVELOPE, entries: [entry(FOLDER)], folders: [{ id: FOLDER, parent_id: null,
      encrypted_name: toBase64(new Uint8Array(29)), revision: "1", archived: false }] };
}

test("backup wire contract round-trips encrypted rows with no plaintext search metadata", () => {
  const input = manifest();
  const parsed = parseVaultBackupManifest(input, OWNER);
  assert.equal(parsed.entries[0].storageKey, `${OWNER}/${ENTRY}`);
  assert.equal(parsed.entries[0].folderId, FOLDER);
  const bytes = serializeVaultBackupManifest({ ownerId: OWNER, createdAt: input.createdAt, envelope: ENVELOPE,
    entries: [{ ...parsed.entries[0], blobFile: `${ENTRY}.bin`, sha256: "a".repeat(64) }], folders: parsed.folders });
  const text = new TextDecoder().decode(bytes);
  assert.equal(text.includes("title"), false);
  assert.equal(text.includes("category"), false);
  const restored = parseVaultBackupManifestBytes(bytes, OWNER);
  assert.equal(restored.entries[0].encryptedMetadata.length, 29);
  bytes.fill(0);
});

test("backup contract rejects wrong owners, unsafe object paths, bad checksums and duplicate IDs", () => {
  const wrongOwner = manifest(); wrongOwner.ownerId = "423e4567-e89b-42d3-a456-426614174000";
  assert.throws(() => parseVaultBackupManifest(wrongOwner, OWNER), /VAULT_BACKUP_INVALID/);
  const wrongPath = manifest(); wrongPath.entries[0].storage_key = `523e4567-e89b-42d3-a456-426614174000/${ENTRY}`;
  assert.throws(() => parseVaultBackupManifest(wrongPath, OWNER), /VAULT_RESPONSE_INVALID/);
  const badHash = manifest(); badHash.entries[0].sha256 = "x".repeat(64);
  assert.throws(() => parseVaultBackupManifest(badHash, OWNER), /VAULT_BACKUP_INVALID/);
  const duplicate = manifest(); duplicate.entries.push(entry(FOLDER));
  assert.throws(() => parseVaultBackupManifest(duplicate, OWNER), /VAULT_BACKUP_INVALID/);
});

test("backup contract rejects cyclic or missing folder relationships and oversized accounting", () => {
  const cycle = manifest();
  cycle.folders = [
    { id: FOLDER, parent_id: "323e4567-e89b-42d3-a456-426614174002", encrypted_name: toBase64(new Uint8Array(29)), revision: 1, archived: false },
    { id: "323e4567-e89b-42d3-a456-426614174002", parent_id: FOLDER, encrypted_name: toBase64(new Uint8Array(29)), revision: 1, archived: false },
  ];
  assert.throws(() => parseVaultBackupManifest(cycle, OWNER), /folder_cycle/);
  const missing = manifest(); missing.entries[0].folder_id = "423e4567-e89b-42d3-a456-426614174000";
  assert.throws(() => parseVaultBackupManifest(missing, OWNER), /missing_entry_folder/);
  const quota = manifest(); quota.entries[0].accounted_bytes = "800000001";
  assert.throws(() => parseVaultBackupManifest(quota, OWNER), /VAULT_RESPONSE_INVALID|total_size/);
});
