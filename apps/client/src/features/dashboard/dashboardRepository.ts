import { vaultStatus } from "./vaultStatus";
import { supabase } from "@/infrastructure/supabase/client";
import { createDashboardLoader, type DashboardData } from "./dashboardData";
import { parsePreferences, reminderUpdate, type Preferences } from "./preferences";
import { withRequestDeadline } from "@/shared/utils/withRequestDeadline";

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


const preferenceError = "Refresh to verify your reminder preferences.";

export async function loadPreferences() {
  if (!supabase) throw new Error(preferenceError);
  const result = await withRequestDeadline(supabase.from("user_preferences")
    .select("revision,notifications_enabled,balance_hidden,generic_push_preview").single(),
    15000, preferenceError, preferenceError);
  if (result.error) throw new Error(preferenceError);
  return parsePreferences(result.data);
}

export async function toggleReminders(current: Preferences) {
  if (!supabase) throw new Error(preferenceError);
  const result = await withRequestDeadline(supabase.rpc("update_preferences", reminderUpdate(current)),
    15000, preferenceError, preferenceError);
  if (result.error) throw new Error(preferenceError);
  const saved = parsePreferences(result.data);
  if (saved.revision !== current.revision + 1 || saved.notifications_enabled === current.notifications_enabled) {
    throw new Error(preferenceError);
  }
  return saved;
}

export async function loadVaultStatus() {
  const unavailable = "Vault status unavailable.";
  if (!supabase) throw new Error(unavailable);
  const response = await withRequestDeadline(
    supabase.rpc("get_vault_usage"), 15_000, unavailable, unavailable,
  );
  if (response.error) throw new Error(unavailable);
  return vaultStatus(response.data);
}
