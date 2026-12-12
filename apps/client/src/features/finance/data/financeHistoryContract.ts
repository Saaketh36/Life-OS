import { parseFinanceSection, type Transaction } from "./financeContract.ts";

export type TransactionDetail = Transaction & { account_id: string; destination_account_id: string | null; category_id: string | null };
function uuid(value: string): boolean { return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value); }

export function parseTransactionDetails(value: unknown): TransactionDetail[] {
  const rows = parseFinanceSection("transactions", value);
  return rows.map((row) => {
    const item = row as TransactionDetail;
    if (!uuid(item.account_id) || item.destination_account_id !== null && !uuid(item.destination_account_id)
      || item.category_id !== null && !uuid(item.category_id)) {
      throw new Error("Transaction details are incomplete. Retry.");
    }
    return item;
  });
}
