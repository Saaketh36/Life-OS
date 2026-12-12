import { parseFinanceSection } from "./financeContract.ts";

export type AccountBalance = { id: string; name: string; kind: "cash" | "bank" | "wallet"; opened_on: string; archived_at: string | null; revision: number; balance_minor: string };
export function parseAccountBalances(input: unknown): AccountBalance[] {
  const accounts = parseFinanceSection("accounts", input);
  return accounts.map(account => {
    const row = account as AccountBalance;
    const revision = Number(row.revision);
    const amount = row.balance_minor;
    if (!Number.isSafeInteger(revision) || revision < 1 || typeof amount !== "string" || !/^-?\d{1,19}$/.test(amount)) {
      throw new Error("Account balance data is invalid. Retry.");
    }
    return { ...row, revision, balance_minor: amount };
  });
}
