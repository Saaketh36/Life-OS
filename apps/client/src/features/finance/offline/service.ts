import type { OfflineFinance } from "./contract";

// Metro selects the Android implementation only for SQLCipher-enabled native builds.
export const offlineFinance: OfflineFinance | null = null;
