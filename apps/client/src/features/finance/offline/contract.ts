import type { FinanceSections } from "../data/financeContract";
import type { Expense, Pending } from "./outbox";

export type FinanceView = {
  data: FinanceSections;
  cachedAt?: number;
  storageError?: boolean;
};

export type OfflineFinance = {
  load(owner: string): Promise<FinanceView>;
  save(owner: string, id: string, expense: Expense): Promise<void>;
  pending(owner: string): Promise<Pending[]>;
  sync(owner: string, force?: boolean): Promise<void>;
  resumeAfterSignIn(owner: string): Promise<void>;
  clearCache(owner: string): Promise<void>;
  subscribe(owner: string, listener: (committed: boolean) => void): () => void;
  monitor(owner: string): () => void;
};
