import * as Crypto from "expo-crypto";
import { readVaultCiphertext, vaultUploadBody } from "./vaultBinary.ts";
import { supabase } from "@/infrastructure/supabase/client";
import { withRequestDeadline } from "@/shared/utils/withRequestDeadline";
import { isCompleteVaultList } from "../domain/vaultContract";
import { vaultCrypto } from "./vaultCryptoAdapter";
import { createVaultService, VaultActionError, type VaultBackend } from "./vaultService";

const REQUEST_TIMEOUT_MS = 20_000;
const VAULT_BUCKET = "lifeos-vault";
const SAFE_RPC_ERRORS = new Set([
  "AUTH_REQUIRED", "VAULT_ALREADY_INITIALIZED", "VAULT_NOT_INITIALIZED", "INVALID_VAULT_ENVELOPE",
  "INVALID_VAULT_QUOTA", "QUOTA_BELOW_USAGE", "VAULT_QUOTA_EXCEEDED", "PROJECT_STORAGE_HEADROOM",
  "STORAGE_USAGE_UNVERIFIABLE", "IDEMPOTENCY_CONFLICT", "UPLOAD_RESERVATION_CLOSED", "UPLOAD_RESERVATION_EXPIRED",
  "UPLOADED_OBJECT_SIZE_MISMATCH", "INVALID_VAULT_UPLOAD", "INVALID_VAULT_FOLDER", "INVALID_VAULT_ENTRY",
  "FOLDER_NOT_EMPTY", "FOLDER_CYCLE", "REVISION_CONFLICT", "NOT_FOUND", "UPLOAD_CLEANUP_NOT_CONFIRMED",
  "DELETE_NOT_STARTED", "STORAGE_DELETE_NOT_CONFIRMED", "UPLOAD_ALREADY_COMPLETE", "NOTE_REPLACEMENT_IN_PROGRESS",
  "VAULT_ENTRY_LIMIT", "VAULT_FOLDER_LIMIT",
]);

function backend() {
  if (!supabase) throw new VaultActionError("VAULT_NOT_CONFIGURED");
  return supabase;
}

function safeErrorCode(error: unknown): string {
  if (!error || typeof error !== "object") return "UNKNOWN";
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" && /^[0-9A-Z]{5}$/.test(code) ? code : "UNKNOWN";
}

function rpcMessage(error: unknown): string | null {
  if (!error || typeof error !== "object") return null;
  const message = (error as { message?: unknown }).message;
  return typeof message === "string" && SAFE_RPC_ERRORS.has(message) ? message : null;
}

async function settle<T>(operation: string, request: PromiseLike<T>): Promise<T> {
  try {
    return await withRequestDeadline(request, REQUEST_TIMEOUT_MS,
      "Vault request timed out. Check your connection and retry.",
      "Vault request could not be completed. Check your connection and retry.");
  } catch (error) {
    const code = error instanceof VaultActionError ? error.code : "NETWORK_OR_TIMEOUT";
    console.error("[vault] operation_failed", { operation, code });
    throw error instanceof VaultActionError ? error : new VaultActionError(code);
  }
}

const vaultBackend: VaultBackend = {
  async currentUserId() {
    const client = backend();
    const result = await settle("session", client.auth.getSession());
    return result.data.session?.user.id ?? null;
  },
  randomUUID: () => Crypto.randomUUID(),
  async reservationState(entryId) {
    const result = await settle("restore_reservation_status", backend().from("vault_upload_reservations").select("state").eq("id", entryId).maybeSingle());
    if (result.error) throw new VaultActionError(safeErrorCode(result.error));
    const state: unknown = result.data?.state ?? null;
    if (state === null || state === "pending" || state === "complete" || state === "deleting" || state === "cancelled") return state;
    throw new VaultActionError("INVALID_VAULT_RESERVATION");
  },
  async isActiveEntry(entryId) {
    const result = await settle("restore_active_entry", backend().from("vault_entries").select("id").eq("id", entryId).eq("state", "active").maybeSingle());
    if (result.error) throw new VaultActionError(safeErrorCode(result.error));
    return result.data?.id === entryId;
  },
  async rpc(name, args) {
    const listing = name === "list_vault_entries" || name === "list_vault_folders";
    const result = await settle(name, backend().rpc(name, args, listing ? { count: "exact" } : undefined));
    if (result.error) {
      // PostgREST resolves failed fetches with status 0 and an empty database code.
      // A failed bootstrap cannot verify credentials. Keep write reconciliation separate.
      const bootstrap = name === "get_vault_envelope" || name === "get_vault_usage";
      const allowed = bootstrap && result.status === 0
        ? "VAULT_CONNECTION_FAILED"
        : rpcMessage(result.error);
      const error = new VaultActionError(allowed ?? safeErrorCode(result.error));
      console.error("[vault] rpc_failed", { operation: name, code: error.code });
      throw error;
    }
    if (listing && !isCompleteVaultList(result.data, result.count)) throw new VaultActionError("VAULT_LIST_INCOMPLETE");
    return result.data;
  },
  async upload(storageKey, ciphertext) {
    const body = vaultUploadBody(ciphertext);
    const result = await settle("upload_ciphertext", backend().storage.from(VAULT_BUCKET).upload(storageKey, body, {
      contentType: "application/octet-stream", headers: { "cache-control": "no-store" }, upsert: false,
    }));
    if (result.error) {
      const error = new VaultActionError(safeErrorCode(result.error));
      console.error("[vault] storage_failed", { operation: "upload_ciphertext", code: error.code });
      throw error;
    }
  },
  async download(storageKey) {
    const result = await settle("download_ciphertext", backend().storage.from(VAULT_BUCKET).download(storageKey));
    if (result.error || !result.data) {
      const error = new VaultActionError(result.error ? safeErrorCode(result.error) : "VAULT_OBJECT_UNAVAILABLE");
      console.error("[vault] storage_failed", { operation: "download_ciphertext", code: error.code });
      throw error;
    }
    return settle("read_ciphertext", readVaultCiphertext(result.data));
  },
  async remove(storageKeys) {
    if (storageKeys.length !== 1 || !/^[0-9a-f-]{36}\/[0-9a-f-]{36}$/i.test(storageKeys[0])) throw new VaultActionError("INVALID_VAULT_STORAGE_KEY");
    const result = await settle("delete_ciphertext", backend().storage.from(VAULT_BUCKET).remove(storageKeys));
    if (result.error) {
      const error = new VaultActionError(safeErrorCode(result.error));
      console.error("[vault] storage_failed", { operation: "delete_ciphertext", code: error.code });
      throw error;
    }
  },
};

export const vaultRepository = createVaultService(vaultBackend, vaultCrypto);
export { VaultActionError } from "./vaultService";
export type { PreparedVaultItem, UnlockedVaultEntry, UnlockedVaultFolder } from "./vaultService";
