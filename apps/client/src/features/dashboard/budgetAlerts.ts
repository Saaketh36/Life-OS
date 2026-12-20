import type { DashboardData } from "./dashboardData.ts";
import { getReportingDate } from "../../shared/utils/reportingPeriod.ts";

export function budgetAlerts(data: DashboardData, now = new Date()) {
  const timezone = data.profile.reporting_timezone;
  const month = getReportingDate(timezone, now).slice(0, 7);
  if (getReportingDate(timezone, new Date(data.as_of)).slice(0, 7) !== month) return [];

  const alerts = new Map<string, { id: string; category: string; threshold: number }>();
  for (const budget of data.budgets) {
    const limit = BigInt(budget.limit_minor);
    const spent = BigInt(budget.spent_minor);
    if (limit <= 0n || spent * 5n < limit * 4n) continue;
    const threshold = spent >= limit ? 100 : 80;
    const id = [month, budget.budget_id, threshold].join("/");
    alerts.set(id, { id, category: budget.category_name, threshold });
  }
  return [...alerts.values()].sort((a, b) => b.threshold - a.threshold);
}
