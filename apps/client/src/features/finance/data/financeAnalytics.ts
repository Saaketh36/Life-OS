import { supabase } from "@/infrastructure/supabase/client";
import { getReportingPeriod, isCalendarDate } from "@/shared/utils/reportingPeriod";
import { withRequestDeadline } from "@/shared/utils/withRequestDeadline";
import { parseFinanceAnalytics, type FinanceAnalytics } from "./financeAnalyticsContract";

function database() { if (!supabase) throw new Error("Finance is not configured."); return supabase; }
export async function currentReportingPeriod(): Promise<{ start: string; end: string }> {
  const response = await withRequestDeadline(database().from("profiles").select("reporting_timezone").single(), 15000,
    "Reporting settings timed out. Retry.", "Reporting settings could not be loaded. Retry.");
  if (response.error || !response.data?.reporting_timezone) throw new Error("Reporting settings could not be loaded. Retry.");
  return getReportingPeriod(response.data.reporting_timezone);
}
export async function loadAnalytics(start: string, end: string): Promise<FinanceAnalytics> {
  if (!isCalendarDate(start) || !isCalendarDate(end) || end <= start) {
    throw new Error("Enter a valid start and end date.");
  }
  const response = await withRequestDeadline(database().rpc("get_finance_analytics", { p_start: start, p_end: end }), 15000,
    "Analytics timed out. Retry.", "Analytics could not be loaded. Retry.");
  if (response.error) throw new Error("Analytics could not be loaded. Retry.");
  const data = parseFinanceAnalytics(response.data);
  if (data.start !== start || data.end !== end) throw new Error("The report dates changed. Reload the selected range.");
  return data;
}
