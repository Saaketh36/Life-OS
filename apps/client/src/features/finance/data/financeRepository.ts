import * as Crypto from "expo-crypto";
import { supabase } from "@/infrastructure/supabase/client";
import { executeFinanceMutation, financeAmount } from "./financeMutation";
import { FinanceContractError, parseFinanceSection, type Account, type Budget, type Category, type FinanceSections, type FinanceSnapshot, type Summary, type Transaction } from "./financeContract";
import { withRequestDeadline } from "@/shared/utils/withRequestDeadline";
import { getReportingPeriod } from "@/shared/utils/reportingPeriod";

export type { Account, Budget, Category, FinanceSnapshot, Summary, Transaction } from "./financeContract";
export { FinanceActionError } from "./financeMutation";

const READ_TIMEOUT_MS = 15000;
const FINANCE_TIMEOUT = "Finance request timed out. Check your connection and retry.";
const FINANCE_FAILURE = "Finance data could not be refreshed. Check your connection and retry.";

function backend() {
  if (!supabase) throw new Error("Finance is not configured. Check the app connection and retry.");
  return supabase;
}

function actionMessage(code: string) {
  if (code === "40001") return "This transaction changed elsewhere. Refresh and review the latest record.";
  if (code === "23505") return "This request conflicts with an existing operation.";
  if (code === "28000") return "Sign in again to save financial records.";
  if (code === "22023") return "Check the amount, account, category, and date.";
  return "The server rejected this transaction. Review the form and try again.";
}

async function read<K extends keyof FinanceSnapshot>(operation: K, request: PromiseLike<{ data: unknown; error: unknown }>): Promise<FinanceSnapshot[K] | null> {
  try {
    const response = await withRequestDeadline(request, READ_TIMEOUT_MS, FINANCE_TIMEOUT, FINANCE_FAILURE);
    if (response.error) throw new Error("request");
    return parseFinanceSection(operation, response.data);
  } catch (error) {
    console.error("[LifeOS] finance_read_failed", {
      operation, field: error instanceof FinanceContractError ? error.field : "request",
    });
    return null;
  }
}

export async function loadFinanceChoices(db = backend()): Promise<Pick<FinanceSections, "accounts" | "categories">> {
  const [accounts, categories] = await Promise.all([
    read("accounts", db.from("finance_accounts").select("id,name,kind,opened_on,archived_at,currency,revision").order("created_at", { ascending: true })),
    read("categories", db.from("finance_categories").select("id,name,kind,archived_at,revision").order("name")),
  ]);
  return { accounts, categories };
}

export async function loadFinance(db = backend()): Promise<FinanceSections> {
  const choices = loadFinanceChoices(db);
  const recent = read("transactions", db.from("finance_transactions").select("id,kind,amount_minor,occurred_at,note,status,revision").order("occurred_at", { ascending: false }).limit(20));
  let period: { start: string; end: string } | null = null;
  try {
    const profile = await withRequestDeadline(db.from("profiles").select("reporting_timezone").single(), READ_TIMEOUT_MS, FINANCE_TIMEOUT, FINANCE_FAILURE);
    if (profile.error || !profile.data?.reporting_timezone) throw new Error("profile");
    period = getReportingPeriod(profile.data.reporting_timezone);
  } catch {
    console.error("[LifeOS] finance_read_failed", { operation: "profile", field: "reporting_timezone_or_request" });
  }
  const [summary, { accounts, categories }, transactions, budgets] = await Promise.all([
    period ? read("summary", db.rpc("get_finance_summary", { p_start: period.start, p_end: period.end })) : null,
    choices,
    recent,
    period ? read("budgets", db.from("finance_budgets").select("id,category_id,limit_minor,period_start,revision").eq("period_start", period.start)) : null,
  ]);
  const errors = (["summary", "accounts", "categories", "transactions", "budgets"] as const)
    .filter((operation, index) => [summary, accounts, categories, transactions, budgets][index] === null)
    .map((operation) => `${operation[0].toUpperCase()}${operation.slice(1)} unavailable. Retry to reload.`);
  return { summary, accounts, categories, transactions, budgets, errors };
}

export async function createAccount(name: string, kind: Account["kind"], openingAmount: string, operationId = Crypto.randomUUID(), openedOn = new Date().toISOString().slice(0, 10)) {
  const db = backend();
  const minor = financeAmount(openingAmount, true);
  return executeFinanceMutation(db.rpc("create_finance_account", {
    p_operation_id: operationId,
    p_name: name,
    p_kind: kind,
    p_opening_balance_minor: minor,
    p_opened_on: openedOn,
  }), () => "Account could not be created. Review the details.",
  "Account creation could not be confirmed. Retry the same request.");
}

export async function createCategory(name: string, kind: Category["kind"], operationId = Crypto.randomUUID()) {
  return executeFinanceMutation(backend().rpc("create_finance_category", {
    p_operation_id: operationId,
    p_name: name,
    p_kind: kind,
  }), code => code === "23505" ? "A category with this name already exists for this type." : "Category could not be created. Review the details.",
  "Category creation could not be confirmed. Retry the same request.");
}

export async function saveTransaction(operationId: string, input: {
  kind: "income" | "expense" | "transfer";
  amount: string;
  accountId: string;
  destinationId?: string;
  categoryId?: string;
  note: string;
  occurredAt: string;
}, db = backend()) {
  const amount = financeAmount(input.amount);
  return executeFinanceMutation(db.rpc("create_finance_transaction", {
    p_operation_id: operationId,
    p_kind: input.kind,
    p_amount_minor: amount,
    p_account_id: input.accountId,
    p_destination_account_id: input.kind === "transfer" ? input.destinationId : null,
    p_category_id: input.kind === "transfer" ? null : input.categoryId,
    p_occurred_at: input.occurredAt,
    p_note: input.note.trim() || null,
  }), actionMessage, "The save result is unknown. Retry the same transaction to confirm it safely.");
}

export async function saveBudget(budget: { id?: string; revision?: number; periodStart: string; categoryId: string | null; limit: string }, operationId = Crypto.randomUUID()) {
  return executeFinanceMutation(backend().rpc("save_finance_budget", {
    p_operation_id: operationId,
    p_budget_id: budget.id ?? null,
    p_expected_revision: budget.revision ?? null,
    p_period_start: budget.periodStart,
    p_category_id: budget.categoryId,
    p_limit_minor: financeAmount(budget.limit),
  }), code => code === "40001" || code === "23505" ? "Budget changed elsewhere. Reload it before saving." : "Budget could not be saved. Review the details.",
  "Budget save could not be confirmed. Retry the same request.");
}

export async function voidTransaction(operationId: string, transactionId: string, revision: number, reason: string) {
  await executeFinanceMutation(backend().rpc("void_finance_transaction", {
    p_operation_id: operationId,
    p_transaction_id: transactionId,
    p_expected_revision: revision,
    p_reason: reason,
  }), actionMessage, "The void result is unknown. Retry to confirm it safely.");
}
