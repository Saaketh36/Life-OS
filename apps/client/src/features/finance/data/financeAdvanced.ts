import * as Crypto from "expo-crypto";
import { supabase } from "@/infrastructure/supabase/client";
import { withRequestDeadline } from "@/shared/utils/withRequestDeadline";
import { isCalendarDate } from "@/shared/utils/reportingPeriod";
import { executeFinanceMutation, financeAmount, financeValidationError } from "./financeMutation";
import { collectFinancePages } from "./financePages";

export type Frequency = "daily" | "weekly" | "monthly" | "yearly";
export type Recurring = { id: string; revision: number; kind: "income" | "expense" | "transfer"; amount_minor: string; account_id: string; destination_account_id: string | null; category_id: string | null; note: string | null; frequency: Frequency; next_due_on: string; active: boolean };
export type Goal = { id: string; revision: number; name: string; target_minor: string; target_on: string | null; archived_at: string | null; contributions: string };
export type Contribution = { id: string; amount_minor: string; contributed_at: string; note: string | null };
const minor = (value: unknown) => (typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? String(value) : typeof value === "string" && /^\d{1,19}$/.test(value) ? value : null);
function db() { if (!supabase) throw new Error("Finance is not configured."); return supabase; }
export function op() { return Crypto.randomUUID(); }
export async function recurringItems(): Promise<Recurring[]> {
  const result = await withRequestDeadline(db().from("finance_recurring").select("id,revision,kind,amount_minor,account_id,destination_account_id,category_id,note,frequency,next_due_on,active").order("next_due_on"),15000,"Recurring items timed out. Retry.","Recurring items unavailable. Retry.");
  if (result.error || !Array.isArray(result.data)) throw new Error("Recurring items unavailable. Retry.");
  return result.data.map(row => {
    const amount = minor(row.amount_minor), revision = Number(row.revision);
    if (!amount || BigInt(amount) <= 0n || !Number.isSafeInteger(revision) || revision < 1 || !isCalendarDate(row.next_due_on)
      || !["income","expense","transfer"].includes(row.kind) || !["daily","weekly","monthly","yearly"].includes(row.frequency)
      || typeof row.id !== "string" || typeof row.account_id !== "string" || typeof row.active !== "boolean"
      || !(row.note === null || typeof row.note === "string")
      || !(row.category_id === null || typeof row.category_id === "string")
      || !(row.destination_account_id === null || typeof row.destination_account_id === "string")) throw new Error("Recurring response is invalid. Retry.");
    return { ...row, amount_minor: amount, revision } as Recurring;
  });
}
export async function saveRecurring(input: Omit<Recurring,"id" | "revision" | "amount_minor"> & { id?: string; revision?: number; amount: string }, operationId: string) {
  if (!isCalendarDate(input.next_due_on)) throw financeValidationError("Enter a valid due date (YYYY-MM-DD).");
  if (!input.account_id || (input.kind === "transfer" ? !input.destination_account_id || input.account_id === input.destination_account_id : !input.category_id)) {
    throw financeValidationError("Choose a valid account and a category or destination.");
  }
  await executeFinanceMutation(db().rpc("save_finance_recurring", { p_operation_id: operationId, p_id: input.id ?? null, p_expected_revision: input.revision ?? null,
    p_kind: input.kind, p_amount_minor: financeAmount(input.amount), p_account_id: input.account_id,
    p_destination_account_id: input.kind === "transfer" ? input.destination_account_id : null,
    p_category_id: input.kind === "transfer" ? null : input.category_id, p_note: input.note?.trim() || null,
    p_frequency: input.frequency, p_next_due_on: input.next_due_on, p_active: input.active }),
    code => code === "40001" ? "Schedule changed elsewhere. Reload before editing." : "Schedule could not be saved. Review the details.",
    "Schedule save could not be confirmed. Retry the same request.");
}
export async function executeRecurring(item: Recurring) {
  return executeFinanceMutation(db().rpc("execute_finance_recurring", { p_schedule_id: item.id, p_due_on: item.next_due_on }),
    () => "Schedule is not due or its account is unavailable. Reload.", "Execution could not be confirmed. Reload before retrying.");
}
export async function goals(): Promise<Goal[]> {
  const [list, contributions] = await Promise.all([
    withRequestDeadline(db().from("finance_goals").select("id,revision,name,target_minor,target_on,archived_at").order("created_at", { ascending:false }),15000,"Goals timed out. Retry.","Goals unavailable. Retry."),
    collectFinancePages(async page => {
      const pageSize = 500;
      const result = await withRequestDeadline(db().from("finance_goal_contributions")
        .select("id,goal_id,amount_minor", { count: "exact" }).order("id").range(page * pageSize, (page + 1) * pageSize - 1),
        15000, "Contributions timed out. Retry.", "Contributions unavailable. Retry.");
      if (result.error || result.count === null || !Array.isArray(result.data)) throw new Error("Contributions unavailable. Retry.");
      return { rows: result.data.map(row => {
        const amount = minor(row.amount_minor);
        if (!amount || typeof row.id !== "string" || typeof row.goal_id !== "string") throw new Error("Goal contribution response is invalid. Retry.");
        return { id: row.id, goalId: row.goal_id, amount };
      }), total: result.count, page, pageSize };
    }, 10000, "There are too many contributions to calculate complete goal totals."),
  ]);
  if (list.error || !Array.isArray(list.data)) throw new Error("Savings goals unavailable. Retry.");
  const sums = new Map<string,bigint>();
  for (const row of contributions) sums.set(row.goalId, (sums.get(row.goalId) ?? 0n) + BigInt(row.amount));
  return list.data.map(row => {
    const amount=minor(row.target_minor), revision=Number(row.revision);
    if (!amount || BigInt(amount)<=0n || !Number.isSafeInteger(revision) || revision<1 || typeof row.id!=="string" || typeof row.name!=="string"
      || !(row.target_on===null || isCalendarDate(row.target_on))
      || !(row.archived_at===null || typeof row.archived_at==="string")) throw new Error("Savings goals response is invalid. Retry.");
    return { ...row, target_minor:amount, revision, contributions:(sums.get(row.id)??0n).toString() } as Goal;
  });
}
export async function saveGoal(input: {id?:string;revision?:number;name:string;amount:string;targetOn:string;archive:boolean}, operationId:string) {
  if (input.targetOn && !isCalendarDate(input.targetOn)) throw financeValidationError("Enter a valid target date (YYYY-MM-DD).");
  await executeFinanceMutation(db().rpc("save_finance_goal",{p_operation_id:operationId,p_id:input.id??null,p_expected_revision:input.revision??null,
    p_name:input.name.trim(),p_target_minor:financeAmount(input.amount),p_target_on:input.targetOn||null,p_archive:input.archive}),
    code => code === "40001" ? "Goal changed elsewhere. Reload before editing." : "Goal could not be saved. Review the details.",
    "Goal save could not be confirmed. Retry the same request.");
}
export async function contributeGoal(id:string, amount:string, note:string,operationId:string) {
  await executeFinanceMutation(db().rpc("contribute_finance_goal",{p_operation_id:operationId,p_goal_id:id,
    p_amount_minor:financeAmount(amount),p_note:note.trim()||null}),
    () => "Contribution was rejected. Check that the goal is active.", "Contribution could not be confirmed. Retry the same request.");
}
export async function goalContributions(id:string): Promise<Contribution[]> {
  const result=await withRequestDeadline(db().from("finance_goal_contributions").select("id,amount_minor,contributed_at,note").eq("goal_id",id).order("contributed_at",{ascending:false}).limit(100),15000,"Contributions timed out. Retry.","Contributions unavailable. Retry.");
  if(result.error || !Array.isArray(result.data)) throw new Error("Contributions unavailable. Retry.");
  return result.data.map(row=>{const amount=minor(row.amount_minor);if(!amount||typeof row.id!=="string"||typeof row.contributed_at!=="string"||!Number.isFinite(Date.parse(row.contributed_at))||!(row.note===null||typeof row.note==="string"))throw new Error("Contribution response is invalid. Retry.");return {...row,amount_minor:amount} as Contribution;});
}
