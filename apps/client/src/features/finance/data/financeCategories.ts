import { supabase } from "@/infrastructure/supabase/client";
import { withRequestDeadline } from "@/shared/utils/withRequestDeadline";
import { parseFinanceSection, type Category } from "./financeContract";
import { executeFinanceMutation, financeValidationError } from "./financeMutation";

function database() { if (!supabase) throw new Error("Finance is not configured."); return supabase; }
export async function loadCategories(): Promise<Category[]> {
  const response = await withRequestDeadline(database().from("finance_categories")
    .select("id,name,kind,archived_at,revision").order("name"), 15000,
    "Categories timed out. Retry.", "Categories could not be loaded. Retry.");
  if (response.error) throw new Error("Categories could not be loaded. Retry.");
  return parseFinanceSection("categories", response.data);
}
export async function updateCategory(category: Category, name: string, archive: boolean, operationId: string): Promise<void> {
  if (!name.trim() || name.trim().length > 60) throw financeValidationError("Category name must be 1 to 60 characters.");
  await executeFinanceMutation(database().rpc("update_finance_category", {
    p_operation_id: operationId, p_category_id: category.id, p_expected_revision: category.revision,
    p_name: name.trim(), p_archive: archive,
  }), code => {
    if (code === "40001") return "Category changed elsewhere. Reload and review it.";
    if (code === "23505") return "A category with this name already exists for this type.";
    if (code === "22023" && archive) return "This category has transactions or budgets and cannot be archived.";
    return "Category could not be updated. Review the details.";
  }, "Category update could not be confirmed. Retry the same request.");
}
