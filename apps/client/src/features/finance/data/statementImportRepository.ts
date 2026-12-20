import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { supabase } from "@/infrastructure/supabase/client";
import { withRequestDeadline } from "@/shared/utils/withRequestDeadline";

const RPC_TIMEOUT_MS = 20_000;
const FAILURE = "Statement import could not be completed. Check your connection and retry.";
const TIMEOUT = "Statement import is still being confirmed. Retry the same request or check import history.";
const INT = /^(0|[1-9][0-9]{0,18})$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type ImportSourceRequest = {
  source_no: 1 | 2;
  account_id: string;
  format: "csv" | "xlsx" | "pdf";
  sheet_index: number;
  file_sha256: string;
  start: string;
  end_exclusive: string;
};

export type ImportLedgerLeg = {
  id: string;
  revision: string;
  status: "posted" | "void";
  booked_on: string;
  side: "debit" | "credit";
  amount_minor: string;
  kind: "income" | "expense" | "transfer";
  counterpart_account_id: string | null;
  note: string | null;
};

export type ImportContextSource = ImportSourceRequest & {
  existing_batch_id: string | null;
  opening_balance_minor: string;
  opened_on: string;
  ledger_opening_minor: string;
  ledger_closing_minor: string;
  legs: ImportLedgerLeg[];
};

export type ImportContext = {
  snapshot: {
    ledger_generation: string;
    reporting_timezone: string;
    profile_revision: string;
    accounts: Array<{ account_id: string; revision: string }>;
  };
  sources: ImportContextSource[];
};

export type ConfirmSource = ImportSourceRequest & {
  mode: "verified" | "unverified";
  opening_minor: string | null;
  closing_minor: string | null;
  acknowledge_unverified: boolean;
  excluded_count: number;
};

export type ConfirmLeg = {
  source_no: number;
  row_no: number;
  booking_date: string;
  side: "debit" | "credit";
  amount_minor: string;
};

export type ConfirmEntry =
  | { action: "create"; legs: ConfirmLeg[]; category_id?: string; note?: string; distinct_ack: boolean }
  | { action: "link"; legs: ConfirmLeg[]; transaction_id: string; expected_revision: string; distinct_ack: boolean };

export type ConfirmImportRequest = { version: 1; snapshot: ImportContext["snapshot"]; sources: ConfirmSource[]; entries: ConfirmEntry[] };
export type ImportReceipt = {
  batch_id: string;
  state: "committed" | "rolled_back";
  created_count: number;
  linked_count: number;
  excluded_count: number;
  committed_at?: string;
  rolled_back_at?: string | null;
  rollback_operation_id?: string | null;
  void_count?: number;
  replayed: boolean;
  sources?: Array<{ source_no: number; mode: string; account_id?: string; format?: string; start?: string; end_exclusive?: string }>;
};

export type ImportHistoryItem = Omit<ImportReceipt, "sources"> & { sources: Array<{
  source_no: number; account_id: string; format: string; start: string; end_exclusive: string; mode: string;
}> };
export type ImportBatchDetail = ImportReceipt & { rows: Array<{
  source_no: number; row_no: number; transaction_id: string; booked_on: string; role: "created" | "linked";
  recorded_revision: string; status: "posted" | "void"; current_revision: string;
}> };

export class StatementImportError extends Error {
  constructor(readonly code: string, message: string, readonly uncertain = false) { super(message); }
}

function client() {
  if (!supabase) throw new StatementImportError("NOT_CONFIGURED", "Finance is not configured on this device.");
  return supabase;
}

async function assertOwner(owner: string) {
  const { data, error } = await client().auth.getSession();
  if (error || !data.session?.user.id || data.session.user.id !== owner) {
    throw new StatementImportError("OWNER_CHANGED", "Your signed-in account changed. Reload Finance before continuing.");
  }
}

function messageFor(code: string) {
  switch (code) {
    case "AUTH_REQUIRED": return "Sign in again to import transactions.";
    case "STALE_IMPORT_CONTEXT": return "Finance changed while this import was under review. Refresh and review the transactions again.";
    case "SOURCE_ALREADY_COVERED": return "This statement has already been imported. Check import history or roll back its prior batch first.";
    case "DUPLICATE_DECISION_REQUIRED": return "A possible duplicate needs your review. Resolve it and confirm again.";
    case "RECONCILIATION_MISMATCH": return "The statement balances do not reconcile with Finance. Correct the anchors or review the entries.";
    case "ROLLBACK_CONFLICT": return "This batch contains transactions that changed or have dependents. Review Finance history before retrying rollback.";
    case "IMPORT_BUSY": return "Finance is processing another change. Wait briefly and retry.";
    case "IMPORT_LIMIT": return "This import exceeds a supported row, size, or date-range limit.";
    case "NOT_FOUND": return "The import receipt is not available yet. Its outcome may still be unknown.";
    case "IDEMPOTENCY_CONFLICT": return "This request ID was already used for a different import. Refresh the import before retrying.";
    default: return "Finance rejected this import. Refresh the review and try again.";
  }
}

function checked<T>(value: unknown, fallbackCode: string): T {
  if (value && typeof value === "object" && !Array.isArray(value) && "error" in value && value.error != null) {
    const error = (value as { error?: unknown }).error;
    const code = error && typeof error === "object" && "message" in error ? String((error as { message: unknown }).message) : "";
    const known = ["AUTH_REQUIRED", "STALE_IMPORT_CONTEXT", "SOURCE_ALREADY_COVERED", "DUPLICATE_DECISION_REQUIRED",
      "RECONCILIATION_MISMATCH", "ROLLBACK_CONFLICT", "IMPORT_BUSY", "IMPORT_LIMIT", "NOT_FOUND", "IDEMPOTENCY_CONFLICT"];
    const stable = known.find(item => code === item || code.includes(` ${item}`)) ?? "FINANCE_REJECTED";
    const hasServerCode = object(error) && typeof error.code === "string" && /^[0-9A-Z]{5}$/.test(error.code);
    throw new StatementImportError(stable, messageFor(stable), !hasServerCode);
  }
  if (!value || typeof value !== "object" || !("data" in value) || (value as { error?: unknown }).error) {
    throw new StatementImportError(fallbackCode, FAILURE, true);
  }
  return (value as { data: T }).data;
}

function object(value: unknown): value is Record<string, unknown> { return !!value && typeof value === "object" && !Array.isArray(value); }
function noPrivateKey(value: unknown): boolean {
  if (Array.isArray(value)) return value.every(noPrivateKey);
  if (!object(value)) return true;
  return !("source_key" in value || "source_hmac_key" in value) && Object.values(value).every(noPrivateKey);
}

function parseContext(value: unknown, request: ImportSourceRequest[]): ImportContext {
  if (!object(value) || !noPrivateKey(value) || !object(value.snapshot) || !Array.isArray(value.sources) || value.sources.length !== request.length) {
    throw new StatementImportError("INVALID_CONTEXT", "Finance returned an invalid statement review context.");
  }
  const snapshot = value.snapshot;
  if (typeof snapshot.ledger_generation !== "string" || !INT.test(snapshot.ledger_generation)
    || typeof snapshot.profile_revision !== "string" || !INT.test(snapshot.profile_revision)
    || typeof snapshot.reporting_timezone !== "string" || !Array.isArray(snapshot.accounts) || snapshot.accounts.length !== request.length) {
    throw new StatementImportError("INVALID_CONTEXT", "Finance returned an invalid statement review context.");
  }
  const accounts = snapshot.accounts.map(item => {
    if (!object(item) || typeof item.account_id !== "string" || !UUID.test(item.account_id) || typeof item.revision !== "string" || !INT.test(item.revision)) {
      throw new StatementImportError("INVALID_CONTEXT", "Finance returned an invalid account revision.");
    }
    return { account_id: item.account_id, revision: item.revision };
  });
  const sources = value.sources.map((item, index) => {
    const original = request[index]!;
    if (!object(item) || item.source_no !== original.source_no || item.account_id !== original.account_id
      || item.format !== original.format || item.sheet_index !== original.sheet_index || item.start !== original.start
      || item.end_exclusive !== original.end_exclusive || typeof item.opening_balance_minor !== "string"
      || typeof item.opened_on !== "string" || typeof item.ledger_opening_minor !== "string"
      || typeof item.ledger_closing_minor !== "string" || !(item.existing_batch_id === null || typeof item.existing_batch_id === "string")
      || !Array.isArray(item.legs) || item.legs.length > 1000) {
      throw new StatementImportError("INVALID_CONTEXT", "Finance returned an invalid account ledger context.");
    }
    const legs = item.legs.map(leg => {
      if (!object(leg) || typeof leg.id !== "string" || !UUID.test(leg.id) || typeof leg.revision !== "number" && typeof leg.revision !== "string"
        || !INT.test(String(leg.revision)) || !["posted", "void"].includes(String(leg.status))
        || typeof leg.booked_on !== "string" || !["debit", "credit"].includes(String(leg.side))
        || typeof leg.amount_minor !== "string" || !INT.test(leg.amount_minor) || !["income", "expense", "transfer"].includes(String(leg.kind))
        || !(leg.counterpart_account_id === null || typeof leg.counterpart_account_id === "string")
        || !(leg.note === null || typeof leg.note === "string")) {
        throw new StatementImportError("INVALID_CONTEXT", "Finance returned an invalid transaction candidate.");
      }
      return { ...leg, revision: String(leg.revision) } as ImportLedgerLeg;
    });
    return { ...original, existing_batch_id: item.existing_batch_id as string | null, opening_balance_minor: item.opening_balance_minor,
      opened_on: item.opened_on, ledger_opening_minor: item.ledger_opening_minor, ledger_closing_minor: item.ledger_closing_minor, legs };
  });
  return { snapshot: { ledger_generation: snapshot.ledger_generation, reporting_timezone: snapshot.reporting_timezone,
    profile_revision: snapshot.profile_revision, accounts }, sources };
}

function parseReceipt(value: unknown, allowMissingReplay = false): ImportReceipt {
  if (!object(value) || typeof value.batch_id !== "string" || !UUID.test(value.batch_id)
    || !["committed", "rolled_back"].includes(String(value.state))
    || (typeof value.replayed !== "boolean" && !(allowMissingReplay && value.replayed === undefined))) {
    throw new StatementImportError("INVALID_RECEIPT", "Finance returned an invalid import receipt.", true);
  }
  const directRollback = value.state === "rolled_back" && Number.isInteger(value.void_count)
    && value.created_count === undefined && value.linked_count === undefined && value.excluded_count === undefined;
  if (!directRollback && (!Number.isInteger(value.created_count) || !Number.isInteger(value.linked_count) || !Number.isInteger(value.excluded_count))) {
    throw new StatementImportError("INVALID_RECEIPT", "Finance returned an invalid import receipt.", true);
  }
  return { ...(value as unknown as ImportReceipt),
    created_count: Number.isInteger(value.created_count) ? value.created_count as number : 0,
    linked_count: Number.isInteger(value.linked_count) ? value.linked_count as number : 0,
    excluded_count: Number.isInteger(value.excluded_count) ? value.excluded_count as number : 0,
    replayed: value.replayed === true };
}

function key(owner: string) { return `lifeos.statement-import.v1.${owner}`; }
export type PendingImport = { owner: string; command: "confirm" | "rollback"; operationId: string; batchId: string };

export async function savePendingImport(pending: PendingImport) {
  const serialized = JSON.stringify(pending);
  if (Platform.OS === "web") window.sessionStorage.setItem(key(pending.owner), serialized);
  else await SecureStore.setItemAsync(key(pending.owner), serialized, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY });
}
export async function loadPendingImport(owner: string): Promise<PendingImport | null> {
  const raw = Platform.OS === "web" ? window.sessionStorage.getItem(key(owner)) : await SecureStore.getItemAsync(key(owner));
  if (raw === null) return null;
  try {
    const value = JSON.parse(raw) as Partial<PendingImport>;
    if (value.owner !== owner || !["confirm", "rollback"].includes(String(value.command))
      || typeof value.operationId !== "string" || !UUID.test(value.operationId) || typeof value.batchId !== "string" || !UUID.test(value.batchId)
      || (value.command === "confirm" && value.batchId !== value.operationId)) throw new Error();
    return value as PendingImport;
  } catch { throw new StatementImportError("INVALID_PENDING", "The previous import request could not be read."); }
}
export async function clearPendingImport(owner: string) {
  if (Platform.OS === "web") window.sessionStorage.removeItem(key(owner));
  else await SecureStore.deleteItemAsync(key(owner));
}

export async function getFinanceImportContext(owner: string, sources: ImportSourceRequest[]): Promise<ImportContext> {
  await assertOwner(owner);
  const response = checked<unknown>(await withRequestDeadline(client().rpc("get_finance_import_context", { p_sources: sources }),
    RPC_TIMEOUT_MS, TIMEOUT, FAILURE), "CONTEXT_REQUEST_FAILED");
  return parseContext(response, sources);
}

export async function confirmFinanceImport(owner: string, operationId: string, request: ConfirmImportRequest): Promise<ImportReceipt> {
  if (!UUID.test(operationId) || request.version !== 1) throw new StatementImportError("INVALID_REQUEST", "Refresh the import review before confirming.");
  await assertOwner(owner);
  const batchId = operationId;
  await savePendingImport({ owner, command: "confirm", operationId, batchId });
  try {
    const response = checked<unknown>(await withRequestDeadline(client().rpc("confirm_finance_import", { p_operation_id: operationId, p_request: request }),
      RPC_TIMEOUT_MS, TIMEOUT, FAILURE), "CONFIRM_REQUEST_FAILED");
    const receipt = parseReceipt(response);
    if (receipt.batch_id !== batchId || receipt.state !== "committed") {
      throw new StatementImportError("CONFIRM_RECEIPT_MISMATCH", TIMEOUT, true);
    }
    try { await clearPendingImport(owner); } catch { /* A durable receipt is stronger; startup can reconcile stale pending IDs. */ }
    return receipt;
  } catch (error) {
    if (error instanceof StatementImportError && !error.uncertain) await clearPendingImport(owner);
    if (!(error instanceof StatementImportError)) throw new StatementImportError("UNKNOWN_OUTCOME", TIMEOUT, true);
    throw error;
  }
}

export async function listFinanceImportBatches(owner: string): Promise<ImportHistoryItem[]> {
  await assertOwner(owner);
  const response = checked<unknown>(await withRequestDeadline(client().rpc("list_finance_import_batches", {
    p_before_at: null, p_before_id: null, p_limit: 50,
  }), 15_000, FAILURE, FAILURE), "HISTORY_REQUEST_FAILED");
  if (!Array.isArray(response) || response.length > 50) throw new StatementImportError("INVALID_HISTORY", "Finance returned invalid import history.");
  return response.map(item => {
    const receipt = parseReceipt(item, true);
    if (!object(item) || !Array.isArray(item.sources)) throw new StatementImportError("INVALID_HISTORY", "Finance returned invalid import history.");
    return { ...receipt, sources: item.sources as ImportHistoryItem["sources"] };
  });
}

export async function getFinanceImportBatch(owner: string, batchId: string): Promise<ImportBatchDetail> {
  await assertOwner(owner);
  const response = checked<unknown>(await withRequestDeadline(client().rpc("get_finance_import_batch", { p_batch_id: batchId }),
    RPC_TIMEOUT_MS, TIMEOUT, FAILURE), "DETAIL_REQUEST_FAILED");
  const receipt = parseReceipt(response, true);
  if (receipt.batch_id !== batchId || !object(response) || !Array.isArray(response.rows) || response.rows.length > 250) throw new StatementImportError("INVALID_DETAIL", "Finance returned invalid import detail.");
  return { ...receipt, rows: response.rows as ImportBatchDetail["rows"] };
}

export async function rollbackFinanceImport(owner: string, operationId: string, batchId: string): Promise<ImportReceipt> {
  if (!UUID.test(operationId) || !UUID.test(batchId)) throw new StatementImportError("INVALID_REQUEST", "Choose a valid import batch.");
  await assertOwner(owner);
  await savePendingImport({ owner, command: "rollback", operationId, batchId });
  try {
    const response = checked<unknown>(await withRequestDeadline(client().rpc("rollback_finance_import", {
      p_operation_id: operationId, p_batch_id: batchId,
    }), RPC_TIMEOUT_MS, TIMEOUT, FAILURE), "ROLLBACK_REQUEST_FAILED");
    const receipt = parseReceipt(response);
    if (receipt.batch_id !== batchId || receipt.state !== "rolled_back" || !Number.isInteger(receipt.void_count)
      || receipt.rollback_operation_id !== operationId) {
      throw new StatementImportError("ROLLBACK_RECEIPT_MISMATCH", "The rollback result did not match the pending request.", true);
    }
    try { await clearPendingImport(owner); } catch { /* Keep the known receipt as the source of truth. */ }
    return receipt;
  } catch (error) {
    if (error instanceof StatementImportError && !error.uncertain) await clearPendingImport(owner);
    if (!(error instanceof StatementImportError)) throw new StatementImportError("UNKNOWN_OUTCOME", TIMEOUT, true);
    throw error;
  }
}
