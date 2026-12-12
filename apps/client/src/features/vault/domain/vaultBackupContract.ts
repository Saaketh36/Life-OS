import { parseVaultEntries, parseVaultEnvelope, parseVaultFolders, type VaultEntryRow } from "./vaultContract.ts";
import { toBase64, type VaultKeyEnvelope } from "./vaultCryptoProtocol.ts";
import type { VaultFolderRow } from "./vaultContract.ts";
import { decodeUtf8, encodeUtf8 } from "./utf8.ts";

export const VAULT_BACKUP_MANIFEST_NAME = "lifeos-vault-backup.json";
export const VAULT_BACKUP_MAX_MANIFEST_BYTES = 20_000_000;
export const VAULT_BACKUP_MAX_ENTRIES = 1000;
export const VAULT_BACKUP_MAX_FOLDERS = 500;

export type VaultBackupEntry = VaultEntryRow & { blobFile: string; sha256: string };
export type VaultBackupManifest = {
  format: "lifeos-vault-backup";
  version: 1;
  ownerId: string;
  createdAt: string;
  envelope: VaultKeyEnvelope & { revision: number };
  entries: VaultBackupEntry[];
  folders: ReturnType<typeof parseVaultFolders>;
};

export type VaultBackupManifestInput = {
  ownerId: string;
  createdAt: string;
  envelope: VaultKeyEnvelope & { revision: number };
  entries: VaultBackupEntry[];
  folders: VaultFolderRow[];
};

function fail(field: string): never { throw new Error(`VAULT_BACKUP_INVALID:${field}`); }

export function parseVaultBackupManifest(value: unknown, expectedOwnerId: string): VaultBackupManifest {
  if (!value || typeof value !== "object" || Array.isArray(value)) return fail("shape");
  const input = value as Record<string, unknown>;
  if (input.format !== "lifeos-vault-backup" || input.version !== 1 || input.ownerId !== expectedOwnerId) return fail("identity");
  if (typeof input.createdAt !== "string" || !Number.isFinite(Date.parse(input.createdAt))
    || new Date(input.createdAt).toISOString() !== input.createdAt) return fail("created_at");
  const parsedEnvelope = parseVaultEnvelope(input.envelope);
  if (!Array.isArray(input.entries) || input.entries.length > VAULT_BACKUP_MAX_ENTRIES
    || !Array.isArray(input.folders) || input.folders.length > VAULT_BACKUP_MAX_FOLDERS) return fail("limits");
  const rows = parseVaultEntries(input.entries, expectedOwnerId);
  const entries: VaultBackupEntry[] = input.entries.map((raw, index) => {
    const record = raw as Record<string, unknown>;
    if (record.blobFile !== `${rows[index].id}.bin` || typeof record.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(record.sha256)) return fail(`entry_${index}`);
    return { ...rows[index], blobFile: record.blobFile, sha256: record.sha256 };
  });
  const folders = parseVaultFolders(input.folders);
  const entryIds = new Set(entries.map(entry => entry.id));
  const folderIds = new Set(folders.map(folder => folder.id));
  if (entryIds.size !== entries.length || folderIds.size !== folders.length) return fail("duplicate_id");
  if (entries.reduce((total, entry) => total + entry.accountedBytes, 0) > 800_000_000) return fail("total_size");
  for (const entry of entries) if (entry.folderId && !folderIds.has(entry.folderId)) return fail("missing_entry_folder");
  for (const folder of folders) if (folder.parentId && !folderIds.has(folder.parentId)) return fail("missing_parent_folder");
  const byId = new Map(folders.map(folder => [folder.id, folder]));
  for (const entry of entries) if (entry.folderId && byId.get(entry.folderId)?.archived) return fail("archived_entry_folder");
  for (const folder of folders) {
    if (!folder.archived && folder.parentId && byId.get(folder.parentId)?.archived) return fail("archived_parent_folder");
    const seen = new Set<string>([folder.id]);
    let parent = folder.parentId;
    while (parent) {
      if (seen.has(parent)) return fail("folder_cycle");
      seen.add(parent);
      parent = byId.get(parent)?.parentId ?? null;
    }
  }
  return { format: "lifeos-vault-backup", version: 1, ownerId: expectedOwnerId, createdAt: input.createdAt,
    envelope: { ...parsedEnvelope.envelope, revision: parsedEnvelope.revision }, entries, folders };
}

/** Serialize only the encrypted database fields; titles and other metadata are never in this manifest. */
export function serializeVaultBackupManifest(input: VaultBackupManifestInput): Uint8Array {
  const wire = {
    format: "lifeos-vault-backup",
    version: 1,
    ownerId: input.ownerId,
    createdAt: input.createdAt,
    envelope: input.envelope,
    entries: input.entries.map(({ blobFile, sha256, ...row }) => ({
      id: row.id,
      folder_id: row.folderId,
      kind: row.kind,
      storage_key: row.storageKey,
      plaintext_bytes: row.plaintextBytes,
      ciphertext_bytes: row.ciphertextBytes,
      accounted_bytes: row.accountedBytes,
      encrypted_metadata: toBase64(row.encryptedMetadata),
      wrapped_data_key: toBase64(row.wrappedDataKey),
      revision: row.revision,
      created_at: row.createdAt,
      updated_at: row.updatedAt,
      blobFile,
      sha256,
    })),
    folders: input.folders.map(folder => ({ id: folder.id, parent_id: folder.parentId,
      encrypted_name: toBase64(folder.encryptedName), revision: folder.revision, archived: folder.archived })),
  };
  const text = JSON.stringify(wire);
  const bytes = encodeUtf8(text);
  if (bytes.length > VAULT_BACKUP_MAX_MANIFEST_BYTES) { bytes.fill(0); return fail("manifest_size"); }
  try {
    parseVaultBackupManifest(JSON.parse(text), input.ownerId);
    return bytes;
  } catch (error) {
    bytes.fill(0);
    throw error;
  }
}

export function parseVaultBackupManifestBytes(bytes: Uint8Array, expectedOwnerId: string): VaultBackupManifest {
  if (!(bytes instanceof Uint8Array) || bytes.length < 2 || bytes.length > VAULT_BACKUP_MAX_MANIFEST_BYTES) return fail("manifest_size");
  try {
    return parseVaultBackupManifest(JSON.parse(decodeUtf8(bytes)), expectedOwnerId);
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("VAULT_BACKUP_INVALID:")) throw error;
    return fail("json");
  }
}
