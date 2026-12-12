import { supabase } from "@/infrastructure/supabase/client";
import { withRequestDeadline } from "@/shared/utils/withRequestDeadline";
import { parseTags, parseTagLinks, type FinanceTag } from "./financeTagsContract";
import { executeFinanceMutation, financeValidationError } from "./financeMutation";
export type { FinanceTag } from "./financeTagsContract";

function database() { if (!supabase) throw new Error("Finance is not configured."); return supabase; }
export async function loadTags(): Promise<FinanceTag[]> {
  const response = await withRequestDeadline(database().from("finance_tags").select("id,name,revision").order("name"), 15000,
    "Tags timed out. Retry.", "Tags could not be loaded. Retry.");
  if (response.error) throw new Error("Tags could not be loaded. Retry.");
  return parseTags(response.data);
}
export async function loadTransactionTags(transactionId: string): Promise<string[]> {
  const response = await withRequestDeadline(database().from("finance_transaction_tags").select("tag_id")
    .eq("transaction_id", transactionId), 15000, "Transaction tags timed out. Retry.", "Transaction tags could not be loaded. Retry.");
  if (response.error) throw new Error("Transaction tags could not be loaded. Retry.");
  return parseTagLinks(response.data);
}
export async function createTag(name: string, operationId: string): Promise<void> {
  if (!name.trim() || name.trim().length > 40) throw financeValidationError("Tag name must be 1 to 40 characters.");
  await executeFinanceMutation(database().rpc("create_finance_tag", { p_operation_id: operationId, p_name: name.trim() }),
    code => code === "23505" ? "This tag already exists." : "Tag could not be created. Review its name.",
    "Tag creation could not be confirmed. Reload tags before retrying.");
}
export async function setTransactionTags(id: string, revision: number, tags: string[], operationId: string): Promise<void> {
  if (tags.length > 10 || new Set(tags).size !== tags.length) throw financeValidationError("Select up to 10 distinct tags.");
  await executeFinanceMutation(database().rpc("set_finance_transaction_tags", {
    p_operation_id: operationId, p_transaction_id: id, p_expected_revision: revision, p_tag_ids: tags,
  }), code => code === "40001" ? "Transaction changed elsewhere. Reload and review its tags."
    : "Selected tags or transaction are no longer available. Reload and retry.",
  "Tag update could not be confirmed. Retry the same request.");
}
