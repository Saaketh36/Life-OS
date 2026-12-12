export const VAULT_SENSITIVE_DRAFT_FIELDS = [
  "setupPassphrase",
  "confirmPassphrase",
  "unlockPassphrase",
  "recoveryKey",
  "backupSecret",
  "noteBody",
  "noteTitle",
  "noteCategory",
  "noteTags",
  "noteExpiry",
  "search",
  "newFolderName",
  "folderEditName",
  "editTitle",
  "editCategory",
  "editTags",
  "editExpiry",
] as const;

export type VaultSensitiveDraftField = typeof VAULT_SENSITIVE_DRAFT_FIELDS[number];
export type VaultSensitiveDraftSetters = Record<VaultSensitiveDraftField, (value: string) => void>;

/** Clear plaintext and unlock material held in screen inputs when the Vault locks. */
export function clearVaultSensitiveDrafts(setters: VaultSensitiveDraftSetters): void {
  for (const field of VAULT_SENSITIVE_DRAFT_FIELDS) setters[field]("");
}
