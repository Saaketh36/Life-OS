export type Account = { id: string; name: string; kind: "cash" | "bank" | "wallet"; opened_on: string; archived_at: string | null; currency?: string };
export type Category = { id: string; name: string; kind: "income" | "expense"; archived_at: string | null; revision: number };
export type Transaction = { id: string; kind: "income" | "expense" | "transfer"; amount_minor: string; occurred_at: string; note: string | null; status: "posted" | "void"; revision: number };
export type Summary = { balance_minor: string; income_minor: string; expense_minor: string; net_savings_minor: string; timezone: string; as_of: string };
export type Budget = { id: string; category_id: string | null; limit_minor: string; period_start: string; revision: number };
export type FinanceSnapshot = { summary: Summary; accounts: Account[]; categories: Category[]; transactions: Transaction[]; budgets: Budget[] };
export type FinanceSections = { summary: Summary | null; accounts: Account[] | null; categories: Category[] | null; transactions: Transaction[] | null; budgets: Budget[] | null; errors: string[] };
export class FinanceContractError extends Error {
  readonly operation: string;
  readonly field: string;
  constructor(operation: string, field: string) {
    super("Finance data is incomplete or invalid. Please retry.");
    this.operation = operation;
    this.field = field;
  }
}
function invalid(operation: string, field: string): never { throw new FinanceContractError(operation, field); }

type RecordValue = Record<string, unknown>;

function isRecord(value: unknown): value is RecordValue {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isMinor(value: unknown, signed = false): value is string {
  return typeof value === "string" && (signed ? /^-?\d{1,19}$/ : /^\d{1,19}$/).test(value);
}
function minor(value: unknown, operation: string, field: string, signed = false): string {
  if (isMinor(value, signed)) return value;
  if (typeof value === "number" && Number.isSafeInteger(value) && (signed || value >= 0)) return String(value);
  return invalid(operation, field);
}

function revision(value: unknown): number | null {
  const parsed = typeof value === "number" ? value
    : typeof value === "string" && /^\d{1,15}$/.test(value) ? Number(value) : NaN;
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function timestamp(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && Number.isFinite(Date.parse(value));
}

function timezone(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0) return false;
  try { new Intl.DateTimeFormat("en-US", { timeZone: value }).format(0); return true; }
  catch { return false; }
}

type ForecastRow = Pick<Transaction, "id" | "kind" | "amount_minor" | "occurred_at" | "status">;

function parseMovement(value: unknown): ForecastRow | null {
  if (!isRecord(value) || typeof value.id !== "string" || !value.id
    || !(value.kind === "income" || value.kind === "expense" || value.kind === "transfer")
    || !timestamp(value.occurred_at)
    || !(value.status === "posted" || value.status === "void")) return null;
  return {
    id: value.id, kind: value.kind, status: value.status, occurred_at: value.occurred_at as string,
    amount_minor: minor(value.amount_minor, "transactions", "amount_minor"),
  };
}

export function parseForecastRows(value: unknown): ForecastRow[] {
  if (!Array.isArray(value)) return invalid("forecast", "transactions");
  return value.map(row => parseMovement(row) ?? invalid("forecast", "transaction"));
}

function parseTransaction(value: unknown): Transaction | null {
  const movement = parseMovement(value);
  if (!movement || !isRecord(value) || !(value.note === null || typeof value.note === "string")) return null;
  const parsedRevision = revision(value.revision);
  return parsedRevision === null ? null : { ...value, ...movement, note: value.note, revision: parsedRevision };
}

function parseAccount(value: unknown): Account | null {
  if (!isRecord(value) || typeof value.id !== "string" || !value.id
    || typeof value.name !== "string" || !value.name
    || !(value.kind === "cash" || value.kind === "bank" || value.kind === "wallet")
    || value.currency !== undefined && typeof value.currency !== "string"
    || !isCalendarDate(value.opened_on)
    || !(value.archived_at === null || timestamp(value.archived_at))) return null;
  return value as Account;
}

function parseCategory(value: unknown): Category | null {
  if (!isRecord(value) || typeof value.id !== "string" || !value.id
    || typeof value.name !== "string" || !value.name
    || !(value.kind === "income" || value.kind === "expense")
    || !(value.archived_at === null || timestamp(value.archived_at))) return null;
  const parsedRevision = revision(value.revision);
  return parsedRevision === null ? null : { ...value, revision: parsedRevision } as Category;
}

function parseBudget(value: unknown): Budget | null {
  if (!isRecord(value) || typeof value.id !== "string" || !value.id
    || !(value.category_id === null || typeof value.category_id === "string")
    || !isCalendarDate(value.period_start)) return null;
  const limit = minor(value.limit_minor, "budgets", "limit_minor");
  if (BigInt(limit) <= 0n) return null;
  const parsedRevision = revision(value.revision);
  return parsedRevision === null ? null : { ...value, limit_minor: limit, revision: parsedRevision } as Budget;
}

export function parseFinanceSection<K extends keyof FinanceSnapshot>(key: K, value: unknown): FinanceSnapshot[K] {
  if (key === "summary") {
    if (!isRecord(value)) return invalid(key, "response");
    const balance_minor = minor(value.balance_minor, key, "balance_minor", true);
    const income_minor = minor(value.income_minor, key, "income_minor");
    const expense_minor = minor(value.expense_minor, key, "expense_minor");
    const net_savings_minor = minor(value.net_savings_minor, key, "net_savings_minor", true);
    if (!timezone(value.timezone) || !timestamp(value.as_of)) return invalid(key, "timezone_or_as_of");
    return { ...value, balance_minor, income_minor, expense_minor, net_savings_minor } as FinanceSnapshot[K];
  }
  if (!Array.isArray(value)) return invalid(key, "response");
  const parse = key === "accounts" ? parseAccount : key === "categories" ? parseCategory
    : key === "transactions" ? parseTransaction : parseBudget;
  const rows = value.map((row: unknown, index: number) => {
    const parsed = parse(row);
    if (parsed === null) return invalid(key, `row_${index}_shape`);
    return parsed;
  });
  return rows as FinanceSnapshot[K];
}

/** Fail closed on unexpected PostgREST/RPC payloads before screens format them. */
export function parseFinanceSnapshot(value: unknown): FinanceSnapshot {
  if (!isRecord(value)) {
    throw new Error("Finance data is incomplete or invalid. Please retry.");
  }
  return {
    summary: parseFinanceSection("summary", value.summary),
    accounts: parseFinanceSection("accounts", value.accounts),
    categories: parseFinanceSection("categories", value.categories),
    transactions: parseFinanceSection("transactions", value.transactions),
    budgets: parseFinanceSection("budgets", value.budgets),
  };
}
import { isCalendarDate } from "../../../shared/utils/reportingPeriod.ts";

