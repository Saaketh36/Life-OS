import { parseVaultUsage } from "../vault/domain/vaultContract.ts";

import { formatBytes } from "../../shared/utils/formatBytes.ts";

export type VaultStatus = { configured: false } | { configured: true; summary: string };

// Home gets display text only. Never pass backend rows, item data or keys through.
export function vaultStatus(raw: unknown): VaultStatus {
  const usage = parseVaultUsage(raw);
  if (!usage.configured) return { configured: false };
  const parts = [formatBytes(usage.committedBytes) + " used"];
  if (usage.reservedBytes) parts.push(formatBytes(usage.reservedBytes) + " reserved");
  parts.push(formatBytes(usage.availableBytes) + " available");
  return { configured: true, summary: parts.join(" · ") };
}
