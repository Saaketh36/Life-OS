import * as Crypto from "expo-crypto";
import { supabase } from "@/infrastructure/supabase/client";
import type { Transaction } from "./financeContract";
import { parseTransactionDetails, type TransactionDetail } from "./financeHistoryContract";
import { executeFinanceMutation, financeAmount, financeValidationError } from "./financeMutation";
import { withRequestDeadline } from "@/shared/utils/withRequestDeadline";
import { localDateBoundary } from "@/shared/utils/localDateBoundary";
import { isCalendarDate } from "@/shared/utils/reportingPeriod";

const deadline = 15000;
export type { TransactionDetail } from "./financeHistoryContract";
export type HistoryFilters = { search?: string; kind?: Transaction["kind"]; status?: Transaction["status"]; accountId?: string; categoryId?: string; tagId?: string; from?: string; before?: string; sort?: "newest" | "oldest" | "amount_high" | "amount_low"; page?: number };
export type HistoryPage = { rows: TransactionDetail[]; total: number; page: number; pageSize: number };
export type AuditEntry = { id: string; revision: number; reason: string | null; recorded_at: string };

function database() {
  if (!supabase) throw new Error("Finance is not configured. Retry when connected.");
  return supabase;
}
function uuid(value: string): boolean { return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value); }
export async function loadHistory(filters: HistoryFilters = {}, options: { pageSize?: number; reportingTimezone?: string } = {}): Promise<HistoryPage> {
  const page = Number.isSafeInteger(filters.page) && (filters.page ?? 0) >= 0 ? filters.page! : 0;
  const pageSize = options.pageSize ?? 20;
  const sort = filters.sort ?? "newest";
  const column = sort.startsWith("amount") ? "amount_minor" : "occurred_at";
  const ascending = sort === "oldest" || sort === "amount_low";
  if (filters.tagId && !uuid(filters.tagId)) throw new Error("Invalid tag filter.");
  const columns = "id,kind,amount_minor,occurred_at,note,status,revision,account_id,destination_account_id,category_id";
  let query = database().from("finance_transactions").select(
    filters.tagId ? `${columns},finance_transaction_tags!inner(tag_id)` : columns, { count: "exact" },
  );
  if (filters.tagId) query = query.eq("finance_transaction_tags.tag_id", filters.tagId);
  if (filters.kind) query = query.eq("kind", filters.kind);
  if (filters.status) query = query.eq("status", filters.status);
  if (filters.accountId) {
    if (!uuid(filters.accountId)) throw new Error("Invalid account filter.");
    query = query.or(`account_id.eq.${filters.accountId},destination_account_id.eq.${filters.accountId}`);
  }
  if (filters.categoryId) {
    if (!uuid(filters.categoryId)) throw new Error("Invalid category filter.");
    query = query.eq("category_id", filters.categoryId);
  }
  if (filters.from && !isCalendarDate(filters.from)) throw new Error("Enter a valid start date.");
  if (filters.before && !isCalendarDate(filters.before)) throw new Error("Enter a valid end date.");
  if (filters.before && filters.from && filters.before <= filters.from) throw new Error("End date must follow start date.");
  let timezone = options.reportingTimezone ?? "";
  if (!timezone && (filters.from || filters.before)) {
    const profile = await withRequestDeadline(database().from("profiles").select("reporting_timezone").single(), deadline,
      "Reporting settings timed out. Retry.", "Reporting settings unavailable. Retry.");
    if (profile.error || typeof profile.data?.reporting_timezone !== "string") throw new Error("Reporting settings unavailable. Retry.");
    timezone = profile.data.reporting_timezone;
  }
  if (filters.from) query = query.gte("occurred_at", localDateBoundary(filters.from, timezone));
  if (filters.before) query = query.lt("occurred_at", localDateBoundary(filters.before, timezone));
  if (filters.search?.trim()) {
    const term = filters.search.trim();
    if (term.length > 100) throw new Error("Search is too long.");
    query = query.ilike("note", `%${term.replace(/[\\%_]/g, "\\$&")}%`);
  }
  const response = await withRequestDeadline(query.order(column, { ascending }).order("id", { ascending }).range(page * pageSize, (page + 1) * pageSize - 1), deadline,
    "Transaction history timed out. Retry.", "Transaction history could not be loaded. Retry.");
  if (response.error) throw new Error("Transaction history could not be loaded. Retry.");
  if (!Number.isSafeInteger(response.count) || response.count === null || response.count < 0) throw new Error("Transaction count is unavailable. Retry.");
  return { rows: parseTransactionDetails(response.data), total: response.count, page, pageSize };
}
export async function loadTransaction(id: string): Promise<TransactionDetail> {
  if (!uuid(id)) throw new Error("Invalid transaction.");
  const response = await withRequestDeadline(database().from("finance_transactions")
    .select("id,kind,amount_minor,occurred_at,note,status,revision,account_id,destination_account_id,category_id")
    .eq("id", id).single(), deadline, "Transaction timed out. Retry.", "Transaction could not be loaded. Retry.");
  if (response.error) throw new Error("Transaction could not be loaded. Retry.");
  return parseTransactionDetails([response.data])[0];
}
export async function loadTransactionAudit(id: string): Promise<AuditEntry[]> {
  if (!uuid(id)) throw new Error("Invalid transaction.");
  const response = await withRequestDeadline(database().from("finance_transaction_audit")
    .select("id,revision,reason,recorded_at").eq("transaction_id", id).order("revision", { ascending: false }), deadline,
    "History timed out. Retry.", "History could not be loaded. Retry.");
  if (response.error || !Array.isArray(response.data)) throw new Error("History could not be loaded. Retry.");
  return response.data.map((entry) => {
    const revision = Number(entry.revision);
    if (typeof entry.id !== "string" || !Number.isSafeInteger(revision) || revision < 1
      || typeof entry.recorded_at !== "string" || !Number.isFinite(Date.parse(entry.recorded_at))
      || entry.reason !== null && typeof entry.reason !== "string") throw new Error("History data is invalid. Retry.");
    return { id: entry.id, revision, reason: entry.reason, recorded_at: entry.recorded_at };
  });
}
export type TransactionEdit = Pick<TransactionDetail, "kind" | "account_id" | "destination_account_id" | "category_id" | "occurred_at"> & { amount: string; note: string };
export async function updateTransaction(input: TransactionDetail, edit: TransactionEdit, operationId: string) {
  if (!uuid(operationId) || !uuid(input.id) || !uuid(input.account_id)) throw financeValidationError("Invalid transaction request.");
  if (!uuid(edit.account_id) || !Number.isFinite(Date.parse(edit.occurred_at)) || new Date(edit.occurred_at).getTime() > Date.now() + 300000
    || edit.kind === "transfer" && (!edit.destination_account_id || !uuid(edit.destination_account_id) || edit.destination_account_id === edit.account_id || edit.category_id !== null)
    || edit.kind !== "transfer" && (edit.destination_account_id !== null || !edit.category_id || !uuid(edit.category_id))) {
    throw financeValidationError("Invalid transaction account, category or timestamp.");
  }
  return executeFinanceMutation(database().rpc("update_finance_transaction", {
    p_operation_id: operationId, p_transaction_id: input.id, p_expected_revision: input.revision,
    p_kind: edit.kind, p_amount_minor: financeAmount(edit.amount), p_account_id: edit.account_id,
    p_destination_account_id: edit.destination_account_id, p_category_id: edit.category_id,
    p_occurred_at: new Date(edit.occurred_at).toISOString(), p_note: edit.note.trim() || null,
  }), code => code === "40001" ? "Transaction changed elsewhere. Reload and review it before editing."
    : "Transaction could not be updated. Review the details.",
  "Transaction update could not be confirmed. Retry the same request.");
}
export function newEditOperationId(): string { return Crypto.randomUUID(); }
