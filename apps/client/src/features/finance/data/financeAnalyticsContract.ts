import { parseFinanceSection, type Summary } from "./financeContract.ts";
import { isCalendarDate } from "../../../shared/utils/reportingPeriod.ts";

export type MonthPoint = { month: string; income_minor: string; expense_minor: string; savings_minor: string };
export type CategoryPoint = { category_id: string; name: string; spent_minor: string };
export type BudgetPoint = { id: string; period_start: string; category_id: string | null; category_name: string; limit_minor: string; spent_minor: string; revision: number };
export type FinanceAnalytics = { summary: Summary; months: MonthPoint[]; categories: CategoryPoint[]; budgets: BudgetPoint[]; start: string; end: string; timezone: string };
const minor = (value: unknown, signed = false): value is string => typeof value === "string" && (signed ? /^-?\d{1,19}$/ : /^\d{1,19}$/).test(value);

export function parseFinanceAnalytics(raw: unknown): FinanceAnalytics {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Analytics response is invalid. Retry.");
  const data = raw as Record<string, unknown>;
  const summary = parseFinanceSection("summary", data.summary);
  if (!isCalendarDate(data.start) || !isCalendarDate(data.end) || data.end <= data.start || data.timezone !== summary.timezone
    || !Array.isArray(data.months) || !Array.isArray(data.categories) || !Array.isArray(data.budgets)) {
    throw new Error("Analytics response is invalid. Retry.");
  }
  const months = data.months.map((item: unknown): MonthPoint => {
    const row = item as MonthPoint;
    if (!row || !isCalendarDate(row.month) || !minor(row.income_minor) || !minor(row.expense_minor) || !minor(row.savings_minor, true)) {
      throw new Error("Monthly trend response is invalid. Retry.");
    }
    return row;
  });
  const categories = data.categories.map((item: unknown): CategoryPoint => {
    const row = item as CategoryPoint;
    if (!row || typeof row.category_id !== "string" || typeof row.name !== "string" || !minor(row.spent_minor)) {
      throw new Error("Category breakdown response is invalid. Retry.");
    }
    return row;
  });
  const budgets = data.budgets.map((item: unknown): BudgetPoint => {
    const row = item as BudgetPoint;
    const revision = Number(row?.revision);
    if (!row || typeof row.id !== "string" || !isCalendarDate(row.period_start)
      || !(row.category_id === null || typeof row.category_id === "string")
      || typeof row.category_name !== "string" || !minor(row.limit_minor) || BigInt(row.limit_minor) <= 0n
      || !minor(row.spent_minor) || !Number.isSafeInteger(revision) || revision < 1) {
      throw new Error("Budget history response is invalid. Retry.");
    }
    return { ...row, revision };
  });
  return { summary, months, categories, budgets, start: data.start, end: data.end, timezone: data.timezone };
}

export function progressPercent(spent: string, limit: string): number {
  if (!minor(spent) || !minor(limit) || BigInt(limit) === 0n) return 0;
  return Number(BigInt(spent) * 100n / BigInt(limit) > 100n ? 100n : BigInt(spent) * 100n / BigInt(limit));
}

// All bars in the same chart must use a single denominator. Keep minor units
// as integers and round only the displayed width, to two decimal places.
export function monthlyBars(months: MonthPoint[]) {
  let peak = 0n;
  for (const row of months) {
    for (const value of [BigInt(row.income_minor), BigInt(row.expense_minor)]) {
      if (value > peak) peak = value;
    }
  }
  const width = (amount: string) =>
    peak === 0n ? 0 : Number((BigInt(amount) * 10_000n + peak / 2n) / peak) / 100;
  return months.map(row => ({
    ...row, incomeWidth: width(row.income_minor), expenseWidth: width(row.expense_minor),
  }));
}
