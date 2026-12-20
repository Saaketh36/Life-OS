import type { AccountBalance } from "../finance/data/financeAccountsContract";
import type { Goal, Recurring } from "../finance/data/financeAdvanced";
import { getReportingDate } from "../../shared/utils/reportingPeriod.ts";

export function paymentAlerts(items: Recurring[], timezone: string, now = new Date()) {
  const today = Date.parse(getReportingDate(timezone, now));
  const alerts = new Map<string, { id: string; days: number; amount: string }>();
  for (const item of items) {
    if (!item.active || item.kind !== "expense") continue;
    const days = (Date.parse(item.next_due_on) - today) / 86_400_000;
    if (!Number.isInteger(days) || days > 7) continue;
    const id = `payment/${item.id}/${item.next_due_on}`;
    alerts.set(id, { id, days, amount: item.amount_minor });
  }
  return [...alerts.values()].sort((a, b) => a.days - b.days);
}

export function goalAlerts(goals: Goal[]) {
  const alerts = new Map<string, { id: string; name: string; milestone: number }>();
  for (const goal of goals) {
    if (goal.archived_at || BigInt(goal.target_minor) <= 0n) continue;
    const progress = BigInt(goal.contributions) * 100n / BigInt(goal.target_minor);
    const milestone = [100, 75, 50, 25].find(value => progress >= BigInt(value));
    if (!milestone) continue;
    const id = `goal/${goal.id}/${goal.target_minor}/${milestone}`;
    alerts.set(id, { id, name: goal.name, milestone });
  }
  return [...alerts.values()].sort((a, b) => b.milestone - a.milestone);
}

export function balanceAlerts(accounts: AccountBalance[]) {
  return accounts
    .filter(account => !account.archived_at && BigInt(account.balance_minor) <= 0n)
    .map(account => ({
      id: `balance/${account.id}/${account.balance_minor}`,
      name: account.name,
      amount: account.balance_minor,
    }))
    .sort((a, b) => BigInt(a.amount) < BigInt(b.amount) ? -1 : BigInt(a.amount) > BigInt(b.amount) ? 1 : 0);
}
