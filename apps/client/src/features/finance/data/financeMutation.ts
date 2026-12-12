import { withRequestDeadline } from "../../../shared/utils/withRequestDeadline.ts";
import { parseRupeesToPaise, paiseToWire } from "../domain/money.ts";

export class FinanceActionError extends Error {
  readonly definitive = true;
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "FinanceActionError";
    this.code = code;
  }
}

export function financeValidationError(message: string): FinanceActionError {
  return new FinanceActionError("validation", message);
}

export function financeAmount(input: string, allowZero = false): string {
  try { return paiseToWire(parseRupeesToPaise(input, allowZero)); }
  catch (error) {
    throw financeValidationError(error instanceof Error ? error.message : "Enter a valid amount.");
  }
}

type MutationResult<T> = { data: T; error: { code?: string } | null };

export async function executeFinanceMutation<T>(
  request: PromiseLike<MutationResult<T>>,
  rejectionMessage: (code: string) => string,
  uncertainMessage: string,
  timeoutMs = 15000,
): Promise<T> {
  const { data, error } = await withRequestDeadline(request, timeoutMs, uncertainMessage, uncertainMessage);
  if (!error) {
    if (data && typeof data === "object" && !Array.isArray(data)) return data;
    throw new Error(uncertainMessage);
  }
  const code = error.code ?? "";
  // These PostgreSQL errors establish rejection or rollback. A gateway or
  // connection error can arrive after commit, so retry it with the same key.
  if (/^(?:(?:22|23|28)[0-9A-Z]{3}|40001|40P01|42501|P000[12])$/.test(code)) {
    throw new FinanceActionError(code, rejectionMessage(code));
  }
  throw new Error(uncertainMessage);
}
