import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";

// Keep the serialized record below 2 KB for native SecureStore.
const capacity = 20;
const retention = 30 * 86400000;
export type Dismissal = { key: string; at: number };

export function fingerprint(owner: string, event: string) {
  return bytesToHex(sha256(utf8ToBytes(JSON.stringify(["lifeos-reminder-v1", owner, event]))));
}

export function readDismissals(raw: string | null, now: number): Dismissal[] {
  if (!raw) return [];
  const rows: unknown = JSON.parse(raw);
  if (!Array.isArray(rows) || rows.length > capacity) throw new Error("Invalid reminder history");
  return rows.filter(row => row && typeof row.key === "string" && /^[a-f0-9]{64}$/.test(row.key)
    && Number.isSafeInteger(row.at) && row.at <= now && now - row.at < retention)
    .map(({ key, at }) => ({ key, at }));
}

export function updateDismissals(rows: Dismissal[], key: string, dismiss: boolean, now: number) {
  const rest = rows.filter(row => row.key !== key && now - row.at < retention);
  return dismiss ? [{ key, at: now }, ...rest].slice(0, capacity) : rest;
}
