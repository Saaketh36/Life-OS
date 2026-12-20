import { VAULT_KDF, VAULT_KDF_ITERATIONS, VAULT_MAX_METADATA_PLAINTEXT_BYTES, VAULT_GCM_OVERHEAD_BYTES, VAULT_MASTER_KEY_BYTES, fromBase64 } from "./vaultCryptoProtocol.ts";
import { decodeUtf8 } from "./utf8.ts";
import type { VaultKeyEnvelope } from "./vaultCryptoProtocol";

export const MAX_VAULT_QUOTA_BYTES = 800_000_000;
export const VAULT_ACTIVITY_LIMIT = 20;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const VAULT_ACTIVITY_LABELS = {
  vault_initialized: "Vault set up",
  entry_created: "Item added",
  entry_updated: "Item updated",
  entry_deleted: "Item deleted",
  folder_created: "Folder added",
  folder_updated: "Folder updated",
  quota_changed: "Storage quota changed",
  key_rotated: "Unlock secrets changed",
} as const;

export class VaultContractError extends Error {
  readonly operation: string;
  readonly field: string;
  constructor(operation: string, field: string) {
    super("VAULT_RESPONSE_INVALID");
    this.name = "VaultContractError";
    this.operation = operation;
    this.field = field;
  }
}

export type VaultEntryRow = {
  id: string;
  folderId: string | null;
  kind: "document" | "note";
  storageKey: string;
  plaintextBytes: number;
  ciphertextBytes: number;
  accountedBytes: number;
  encryptedMetadata: Uint8Array;
  wrappedDataKey: Uint8Array;
  revision: number;
  createdAt: string;
  updatedAt: string;
};

export type VaultFolderRow = { id: string; parentId: string | null; encryptedName: Uint8Array; revision: number; archived: boolean };
export type VaultActivity = { label: typeof VAULT_ACTIVITY_LABELS[keyof typeof VAULT_ACTIVITY_LABELS]; createdAt: string };
export type VaultUsage = { configured: boolean; quotaBytes: number; committedBytes: number; reservedBytes: number; availableBytes: number };
export type VaultEntryMetadata = {
  version: 1;
  title: string;
  fileName: string | null;
  mimeType: "application/pdf" | "image/jpeg" | "image/png" | "text/plain";
  category: string | null;
  tags: string[];
  expiryDate: string | null;
  favourite?: boolean;
  updatedAt: string;
};

function fail(operation: string, field: string): never { throw new VaultContractError(operation, field); }
function record(value: unknown, operation: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return fail(operation, "response");
  return value as Record<string, unknown>;
}
function integer(value: unknown, operation: string, field: string, min: number, max: number): number {
  if ((typeof value !== "number" && typeof value !== "string") || !/^(0|[1-9][0-9]*)$/.test(String(value))) return fail(operation, field);
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) return fail(operation, field);
  return parsed;
}
export function isVaultUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}
function uuid(value: unknown, operation: string, field: string): string {
  if (!isVaultUuid(value)) return fail(operation, field);
  return value.toLowerCase();
}
function timestamp(value: unknown, operation: string, field: string): string {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) return fail(operation, field);
  return value;
}
function calendarDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0,10) === value;
}
function encrypted(value: unknown, operation: string, field: string, min: number, max: number): Uint8Array {
  if (typeof value !== "string") return fail(operation, field);
  try {
    const bytes = fromBase64(value, max);
    if (bytes.length < min || bytes.length > max) return fail(operation, field);
    return bytes;
  } catch {
    return fail(operation, field);
  }
}

export function parseVaultEnvelope(value: unknown): { envelope: VaultKeyEnvelope; revision: number } {
  const row = record(value, "get_vault_envelope");
  if (row.version !== 1 || row.kdf !== VAULT_KDF || row.iterations !== VAULT_KDF_ITERATIONS) return fail("get_vault_envelope", "crypto_parameters");
  const salt = encrypted(row.salt, "get_vault_envelope", "salt", 16, 16);
  const passphraseWrap = encrypted(row.passphraseWrap, "get_vault_envelope", "passphrase_wrap", 60, 60);
  const recoveryWrap = encrypted(row.recoveryWrap, "get_vault_envelope", "recovery_wrap", 60, 60);
  salt.fill(0); passphraseWrap.fill(0); recoveryWrap.fill(0);
  return {
    envelope: { version: 1, kdf: VAULT_KDF, iterations: VAULT_KDF_ITERATIONS, salt: row.salt as string,
      passphraseWrap: row.passphraseWrap as string, recoveryWrap: row.recoveryWrap as string },
    revision: integer(row.revision, "get_vault_envelope", "revision", 1, Number.MAX_SAFE_INTEGER),
  };
}

export function isCompleteVaultList(value: unknown, count: number | null): value is unknown[] {
  return Array.isArray(value) && count === value.length;
}

export function parseVaultEntries(value: unknown, ownerId: string): VaultEntryRow[] {
  if (!Array.isArray(value) || value.length > 1000) return fail("list_vault_entries", "rows");
  const owner = uuid(ownerId, "list_vault_entries", "owner");
  return value.map((raw, index) => {
    const row = record(raw, "list_vault_entries");
    const field = (name: string) => `rows[${index}].${name}`;
    const id = uuid(row.id, "list_vault_entries", field("id"));
    if (row.kind !== "document" && row.kind !== "note") return fail("list_vault_entries", field("kind"));
    const storageKey = row.storage_key;
    if (typeof storageKey !== "string" || storageKey !== `${owner}/${id}`) return fail("list_vault_entries", field("storage_key"));
    const plaintextBytes = integer(row.plaintext_bytes, "list_vault_entries", field("plaintext_bytes"), 1, 10_000_000);
    const ciphertextBytes = integer(row.ciphertext_bytes, "list_vault_entries", field("ciphertext_bytes"), 29, 10_000_028);
    if (ciphertextBytes !== plaintextBytes + VAULT_GCM_OVERHEAD_BYTES) return fail("list_vault_entries", field("ciphertext_bytes"));
    const encryptedMetadata = encrypted(row.encrypted_metadata, "list_vault_entries", field("encrypted_metadata"), 29, VAULT_MAX_METADATA_PLAINTEXT_BYTES + VAULT_GCM_OVERHEAD_BYTES);
    const wrappedDataKey = encrypted(row.wrapped_data_key, "list_vault_entries", field("wrapped_data_key"), VAULT_MASTER_KEY_BYTES + VAULT_GCM_OVERHEAD_BYTES, VAULT_MASTER_KEY_BYTES + VAULT_GCM_OVERHEAD_BYTES);
    const accountedBytes = integer(row.accounted_bytes, "list_vault_entries", field("accounted_bytes"), ciphertextBytes + 89, ciphertextBytes + 16_472);
    const folderId = row.folder_id === null ? null : uuid(row.folder_id, "list_vault_entries", field("folder_id"));
    return { id, folderId, kind: row.kind, storageKey, plaintextBytes, ciphertextBytes, accountedBytes,
      encryptedMetadata, wrappedDataKey, revision: integer(row.revision, "list_vault_entries", field("revision"), 1, Number.MAX_SAFE_INTEGER),
      createdAt: timestamp(row.created_at, "list_vault_entries", field("created_at")),
      updatedAt: timestamp(row.updated_at, "list_vault_entries", field("updated_at")) };
  });
}

export function parseVaultFolders(value: unknown): VaultFolderRow[] {
  if (!Array.isArray(value) || value.length > 500) return fail("list_vault_folders", "rows");
  return value.map((raw, index) => {
    const row = record(raw, "list_vault_folders");
    const field = (name: string) => `rows[${index}].${name}`;
    if (typeof row.archived !== "boolean") return fail("list_vault_folders", field("archived"));
    return { id: uuid(row.id, "list_vault_folders", field("id")),
      parentId: row.parent_id === null ? null : uuid(row.parent_id, "list_vault_folders", field("parent_id")),
      encryptedName: encrypted(row.encrypted_name, "list_vault_folders", field("encrypted_name"), 29, 16412),
      revision: integer(row.revision, "list_vault_folders", field("revision"), 1, Number.MAX_SAFE_INTEGER), archived: row.archived };
  });
}

export function parseVaultActivity(value: unknown): VaultActivity[] {
  const operation = "get_vault_audit";
  if (!Array.isArray(value) || value.length > VAULT_ACTIVITY_LIMIT) return fail(operation, "rows");
  return value.map((raw, index) => {
    const row = record(raw, operation);
    if (typeof row.event !== "string" || !Object.prototype.hasOwnProperty.call(VAULT_ACTIVITY_LABELS, row.event)) {
      return fail(operation, `rows[${index}].event`);
    }
    const label = VAULT_ACTIVITY_LABELS[row.event as keyof typeof VAULT_ACTIVITY_LABELS];
    const createdAt = new Date(timestamp(row.created_at, operation, `rows[${index}].created_at`)).toISOString();
    return { label, createdAt };
  });
}

export function parseVaultUsage(value: unknown): VaultUsage {
  const row = record(value, "get_vault_usage");
  if (row.configured === false) return { configured: false, quotaBytes: MAX_VAULT_QUOTA_BYTES, committedBytes: 0, reservedBytes: 0, availableBytes: MAX_VAULT_QUOTA_BYTES };
  if (row.configured !== true) return fail("get_vault_usage", "configured");
  const quotaBytes = integer(row.quota_bytes, "get_vault_usage", "quota_bytes", 1, MAX_VAULT_QUOTA_BYTES);
  const committedBytes = integer(row.committed_bytes, "get_vault_usage", "committed_bytes", 0, quotaBytes);
  const reservedBytes = integer(row.reserved_bytes, "get_vault_usage", "reserved_bytes", 0, quotaBytes);
  const availableBytes = integer(row.available_bytes, "get_vault_usage", "available_bytes", 0, quotaBytes);
  if (committedBytes + reservedBytes > quotaBytes || availableBytes !== quotaBytes - committedBytes - reservedBytes) return fail("get_vault_usage", "usage_totals");
  return { configured: true, quotaBytes, committedBytes, reservedBytes, availableBytes };
}

export function parseVaultEntryMetadata(bytes: Uint8Array, kind: VaultEntryRow["kind"]): VaultEntryMetadata {
  if (!(bytes instanceof Uint8Array) || bytes.length < 2 || bytes.length > VAULT_MAX_METADATA_PLAINTEXT_BYTES) return fail("decrypt_vault_metadata", "size");
  let value: unknown;
  try { value = JSON.parse(decodeUtf8(bytes)); } catch { return fail("decrypt_vault_metadata", "json"); }
  const row = record(value, "decrypt_vault_metadata");
  if (row.version !== 1 || typeof row.title !== "string" || row.title.trim().length < 1 || row.title.length > 120
    || /[\u0000-\u001f\u007f]/.test(row.title)
    || !Array.isArray(row.tags) || row.tags.length > 30) return fail("decrypt_vault_metadata", "fields");
  const fileName = row.fileName === null ? null : typeof row.fileName === "string" && row.fileName.length <= 255
    && !/[\\/\u0000-\u001f\u007f]/.test(row.fileName) ? row.fileName : fail("decrypt_vault_metadata", "file_name");
  if ((kind === "note" && fileName !== null) || (kind === "document" && fileName === null)) return fail("decrypt_vault_metadata", "file_name_kind");
  const allowedMime = kind === "note" ? row.mimeType === "text/plain" : ["application/pdf", "image/jpeg", "image/png"].includes(String(row.mimeType));
  if (!allowedMime) return fail("decrypt_vault_metadata", "mime_type");
  const tags = row.tags.map((tag, index) => {
    if (typeof tag !== "string" || tag.trim().length < 1 || tag.length > 40 || /[\u0000-\u001f\u007f]/.test(tag)) return fail("decrypt_vault_metadata", `tags[${index}]`);
    return tag.trim();
  });
  const category = row.category === null ? null : typeof row.category === "string" && row.category.length <= 80
    && !/[\u0000-\u001f\u007f]/.test(row.category) ? row.category : fail("decrypt_vault_metadata", "category");
  const expiryDate = row.expiryDate === null ? null : calendarDate(row.expiryDate) ? row.expiryDate : fail("decrypt_vault_metadata", "expiry_date");
  const favourite = row.favourite;
  if (favourite !== undefined && typeof favourite !== "boolean") return fail("decrypt_vault_metadata", "favourite");
  const updatedAt = timestamp(row.updatedAt, "decrypt_vault_metadata", "updated_at");
  if (new Date(updatedAt).toISOString() !== updatedAt) return fail("decrypt_vault_metadata", "updated_at_format");
  return { version: 1, title: row.title.trim(), fileName, mimeType: row.mimeType as VaultEntryMetadata["mimeType"], category, tags, expiryDate, updatedAt,
    ...(favourite === undefined ? {} : { favourite }) };
}

export function searchableVaultText(metadata: VaultEntryMetadata): string {
  return [metadata.title, metadata.fileName ?? "", metadata.category ?? "", ...metadata.tags].join(" ").toLocaleLowerCase();
}
