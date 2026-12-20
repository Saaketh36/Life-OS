import type { Transaction } from "@/features/finance/data/financeRepository";
import { getReportingPeriod, isValidTimezone, reportingDateFormatter } from "../../shared/utils/reportingPeriod.ts";
import { withRequestDeadline } from "../../shared/utils/withRequestDeadline.ts";

export type DashboardData = {
  profile: {
    display_name: string;
    reporting_timezone: string;
    privacy_mode: boolean;
    revision: number;
  };
  summary: {
    balance_minor: string;
    income_minor: string;
    expense_minor: string;
    net_savings_minor: string;
    timezone: string;
    as_of: string;
  };
  budgets: {
    budget_id: string;
    category_id: string | null;
    category_name: string;
    limit_minor: string;
    spent_minor: string;
    revision: number;
  }[];
  recent_transactions: Transaction[];
  as_of: string;
};

type RecordValue = Record<string, unknown>;
type Period = { start: string; end: string };

function withDeadline<T>(request: PromiseLike<T>, timeoutMs: number): Promise<T> {
  return withRequestDeadline(request, timeoutMs,
    "Dashboard request timed out. Check your connection and retry.",
    "Dashboard could not be refreshed. Check your connection and retry.");
}

export type DashboardBackend = {
  loadTimezone: () => PromiseLike<{ data: unknown; error: unknown }>;
  loadSummary: (period: Period) => PromiseLike<{ data: unknown; error: unknown }>;
};

function isRecord(value: unknown): value is RecordValue {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isMinor(value: unknown, allowNegative = false): value is string {
  return typeof value === "string" && (allowNegative ? /^-?\d{1,19}$/ : /^\d{1,19}$/).test(value);
}

function isRevision(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function isTimestamp(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && Number.isFinite(Date.parse(value));
}

function isTransaction(value: unknown): value is Transaction {
  if (!isRecord(value)) return false;
  return typeof value.id === "string" && value.id.length > 0
    && (value.kind === "income" || value.kind === "expense" || value.kind === "transfer")
    && isMinor(value.amount_minor) && isTimestamp(value.occurred_at)
    && (value.note === null || typeof value.note === "string")
    && (value.status === "posted" || value.status === "void")
    && isRevision(value.revision);
}

function isBudget(value: unknown): value is DashboardData["budgets"][number] {
  if (!isRecord(value)) return false;
  return typeof value.budget_id === "string" && value.budget_id.length > 0
    && (value.category_id === null || typeof value.category_id === "string")
    && typeof value.category_name === "string"
    && isMinor(value.limit_minor) && BigInt(value.limit_minor) > 0n
    && isMinor(value.spent_minor)
    && isRevision(value.revision);
}

/** Validate JSONB before it reaches render code that formats amounts or dates. */
export function parseDashboardData(value: unknown): DashboardData {
  if (!isRecord(value) || !isRecord(value.profile) || !isRecord(value.summary)) {
    throw new Error("Dashboard data is incomplete or invalid. Please retry.");
  }

  const profile = value.profile;
  const summary = value.summary;
  const validProfile = typeof profile.display_name === "string"
    && isValidTimezone(profile.reporting_timezone)
    && typeof profile.privacy_mode === "boolean"
    && isRevision(profile.revision);
  const validSummary = isMinor(summary.balance_minor, true)
    && isMinor(summary.income_minor)
    && isMinor(summary.expense_minor)
    && isMinor(summary.net_savings_minor, true)
    && isValidTimezone(summary.timezone)
    && isTimestamp(summary.as_of);
  const validLists = Array.isArray(value.budgets) && value.budgets.every(isBudget)
    && Array.isArray(value.recent_transactions) && value.recent_transactions.every(isTransaction);

  if (!validProfile || !validSummary || !validLists || !isTimestamp(value.as_of)) {
    throw new Error("Dashboard data is incomplete or invalid. Please retry.");
  }

  return value as unknown as DashboardData;
}

export function createDashboardLoader(
  backend: DashboardBackend,
  options: { timeoutMs?: number; now?: () => Date } = {},
): () => Promise<DashboardData> {
  const timeoutMs = options.timeoutMs ?? 15000;
  const now = options.now ?? (() => new Date());

  return async () => {
    const profileResult = await withDeadline(backend.loadTimezone(), timeoutMs);
    if (profileResult.error || !isRecord(profileResult.data)
      || !isValidTimezone(profileResult.data.reporting_timezone)) {
      throw new Error("Dashboard profile could not be loaded. Please retry.");
    }

    const period = getReportingPeriod(profileResult.data.reporting_timezone, now());
    const summaryResult = await withDeadline(backend.loadSummary(period), timeoutMs);
    if (summaryResult.error) {
      throw new Error("Dashboard could not be refreshed. Check your connection and retry.");
    }
    const data = parseDashboardData(summaryResult.data);
    if (data.profile.reporting_timezone !== profileResult.data.reporting_timezone
      || data.summary.timezone !== data.profile.reporting_timezone) {
      throw new Error("Reporting timezone changed. Refresh to load the correct period.");
    }
    return data;
  };
}

// Check locally while Home is visible. Only a change of reporting day warrants
// another read, including a clock correction that moves the calendar backward.
export function reportingDayChanged(timezone: string, loadedAt: Date) {
  const format = reportingDateFormatter(timezone);
  const day = format(loadedAt);
  return (now: Date) => format(now) !== day;
}
