import { supabase } from "@/infrastructure/supabase/client";
import { withRequestDeadline } from "@/shared/utils/withRequestDeadline";
import { parseAccountBalances, type AccountBalance } from "./financeAccountsContract";
import { executeFinanceMutation, financeValidationError } from "./financeMutation";

export type { AccountBalance } from "./financeAccountsContract";
function database() { if (!supabase) throw new Error("Finance is not configured."); return supabase; }
export async function loadAccountBalances(): Promise<AccountBalance[]> {
  const response = await withRequestDeadline(database().rpc("get_finance_account_balances"), 15000,
    "Accounts timed out. Retry.", "Accounts could not be loaded. Retry.");
  if (response.error) throw new Error("Accounts could not be loaded. Retry.");
  return parseAccountBalances(response.data);
}
export async function updateAccount(account: AccountBalance, name: string, archive: boolean, operationId: string): Promise<void> {
  if (!name.trim() || name.trim().length > 60) throw financeValidationError("Account name must be 1 to 60 characters.");
  await executeFinanceMutation(database().rpc("update_finance_account", {
    p_operation_id: operationId, p_account_id: account.id, p_expected_revision: account.revision,
    p_name: name.trim(), p_archive: archive,
  }), code => {
    if (code === "40001") return "Account changed elsewhere. Reload and review it.";
    if (code === "22023" && archive) return "Move the remaining balance before archiving this account.";
    return "Account could not be updated. Review the details.";
  }, "Account update could not be confirmed. Retry the same request.");
}
