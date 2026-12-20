import { AppState } from "react-native";
import NetInfo from "@react-native-community/netinfo";
import { createClient } from "@supabase/supabase-js";
import { getPublicEnv } from "@/config/env";
import { supabase } from "@/infrastructure/supabase/client";
import { FinanceActionError } from "../data/financeMutation";
import { loadFinance, saveTransaction } from "../data/financeRepository";
import { parseFinanceSnapshot } from "../data/financeContract";
import { enqueue, listPending, replay, resumeAfterSignIn, RetryLater, type Store } from "./outbox";
import { createSyncQueue } from "./syncQueue";
import { withStore } from "./store.android";
import type { OfflineFinance } from "./contract";

const listeners = new Map<string, Set<(committed: boolean) => void>>();
const syncExpenses = createSyncQueue(synchronize);
const epochs = new Map<string, number>();

function notify(owner: string, committed: boolean) {
  listeners.get(owner)?.forEach((listener) => listener(committed));
}

// Pin every request to the checked session. A subsequent account switch cannot
// substitute a new owner's credentials into an in-flight batch.
async function clientFor(owner: string, request: typeof fetch = fetch) {
  const env = getPublicEnv();
  const session = (await supabase?.auth.getSession())?.data.session;
  if (!env || !session || session.user.id !== owner) {
    throw new FinanceActionError("28000", "Sign in to synchronize expenses.");
  }
  return createClient(env.supabaseUrl, env.supabaseAnonKey, {
    accessToken: async () => session.access_token,
    global: { fetch: request },
  });
}

function storeFor(owner: string): Store {
  return {
    runAsync: (sql, ...values) => withStore(owner, (db) => db.runAsync(sql, ...values)),
    getFirstAsync: (sql, ...values) => withStore(owner, (db) => db.getFirstAsync(sql, ...values)),
    getAllAsync: (sql, ...values) => withStore(owner, (db) => db.getAllAsync(sql, ...values)),
  };
}

async function cached(owner: string) {
  const row = await withStore(owner, (db) =>
    db.getFirstAsync<{ saved: number; data: string }>(
      "SELECT saved,data FROM snapshot WHERE owner=?",
      owner,
    ),
  );
  if (!row) return null;
  return { data: { ...parseFinanceSnapshot(JSON.parse(row.data)), errors: [] }, cachedAt: row.saved };
}

async function synchronize(owner: string, force: boolean) {
  const db = storeFor(owner);
  const committed = await replay(
    db,
    owner,
    async (id, expense) => {
      for (let attempt = 0; attempt < 2; attempt++) {
        let unauthorized = false;
        let backoff: RetryLater | undefined;
        const client = await clientFor(owner, async (url, options) => {
          const response = await fetch(url, options);
          unauthorized = response.status === 401;
          if (
            response.status === 429 ||
            (response.status === 503 && response.headers.has("retry-after"))
          ) {
            backoff = new RetryLater(response.headers.get("retry-after"));
          }
          return response;
        });
        try {
          return await saveTransaction(id, expense, client);
        } catch (error) {
          if (backoff) throw backoff;
          if (!unauthorized) throw error;
          if (attempt || (await supabase?.auth.getSession())?.data.session?.user.id !== owner) break;
          const renewed = await supabase?.auth.refreshSession();
          if (renewed?.data.session?.user.id !== owner) break;
        }
      }
      throw new FinanceActionError("28000", "Sign in again to synchronize expenses.");
    },
    Date.now,
    force,
  );
  if (committed) {
    epochs.set(owner, (epochs.get(owner) ?? 0) + 1);
  }
  notify(owner, committed > 0);
}

export const offlineFinance: OfflineFinance = {
  async load(owner) {
    const epoch = (epochs.get(owner) ?? 0) + 1;
    epochs.set(owner, epoch);
    const connection = await NetInfo.fetch().catch(() => null);
    if (connection?.isConnected === false || connection?.isInternetReachable === false) {
      const last = await cached(owner).catch(() => null);
      if (last) return last;
      throw new Error("Connect once to load Finance on this device.");
    }
    let data;
    try {
      data = await loadFinance(await clientFor(owner));
    } catch {
      const last = await cached(owner).catch(() => null);
      if (last) return last;
      throw new Error("Finance could not be loaded. Check your connection.");
    }
    if (data.errors.length) {
      if (!data.accounts && !data.categories && !data.summary) {
        const last = await cached(owner).catch(() => null);
        if (last) return last;
      }
      return { data };
    }
    try {
      const snapshot = parseFinanceSnapshot(data);
      await withStore(owner, async (db) => {
        if (epochs.get(owner) !== epoch) return;
        await db.runAsync(
          "INSERT OR REPLACE INTO snapshot(owner,saved,data) VALUES(?,?,?)",
          owner,
          Date.now(),
          JSON.stringify(snapshot),
        );
      });
      return { data };
    } catch {
      return { data, storageError: true };
    }
  },
  async save(owner, id, expense) {
    await enqueue(storeFor(owner), owner, id, expense);
    notify(owner, false);
    void this.sync(owner).catch(() => notify(owner, false));
  },
  pending: (owner) => listPending(storeFor(owner), owner),
  sync: syncExpenses,
  async resumeAfterSignIn(owner) {
    const result = await resumeAfterSignIn(storeFor(owner), owner);
    if (result.changes) {
      notify(owner, false);
      void this.sync(owner).catch(() => notify(owner, false));
    }
  },
  async clearCache(owner) {
    epochs.set(owner, (epochs.get(owner) ?? 0) + 1);
    await storeFor(owner).runAsync("DELETE FROM snapshot WHERE owner=?", owner);
  },
  subscribe(owner, listener) {
    const group = listeners.get(owner) ?? new Set();
    group.add(listener);
    listeners.set(owner, group);
    return () => {
      group.delete(listener);
      if (!group.size) listeners.delete(owner);
    };
  },
  monitor(owner) {
    const auth = supabase?.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT" || (session && session.user.id !== owner)) {
        void this.clearCache(owner).catch(() => notify(owner, false));
      }
    });
    let online: boolean | undefined;
    let active = AppState.currentState === "active";
    let timer: ReturnType<typeof setInterval> | undefined;
    const sync = () => {
      if (online && active) void this.sync(owner).catch(() => notify(owner, false));
    };
    const update = () => {
      clearInterval(timer);
      if (active && online) {
        sync();
        timer = setInterval(sync, 60000);
      }
    };
    const unsubscribe = NetInfo.addEventListener((state) => {
      const previous = online;
      online = state.isConnected === true && state.isInternetReachable !== false;
      if (active && previous !== undefined && previous !== online) notify(owner, true);
      update();
    });
    const subscription = AppState.addEventListener("change", (state) => {
      active = state === "active";
      update();
    });
    return () => {
      clearInterval(timer);
      auth?.data.subscription.unsubscribe();
      unsubscribe();
      subscription.remove();
    };
  },
};
