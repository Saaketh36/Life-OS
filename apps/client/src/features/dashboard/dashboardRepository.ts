import { supabase } from "@/infrastructure/supabase/client";
import { createDashboardLoader, type DashboardData } from "./dashboardData";

export type { DashboardData } from "./dashboardData";

export async function loadDashboard(): Promise<DashboardData> {
  if (!supabase) {
    throw new Error("Dashboard is not configured. Check the app connection and retry.");
  }
  const db = supabase;

  return createDashboardLoader({
    loadTimezone: () => db
      .from("profiles")
      .select("reporting_timezone")
      .single(),
    loadSummary: ({ start, end }) => db.rpc("get_dashboard_summary", {
      p_period_start: start,
      p_period_end: end,
    }),
  })();
}
