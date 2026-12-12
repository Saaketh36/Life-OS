export type VaultSetupStage =
  | "owner_check"
  | "owner_recheck"
  | "random_material"
  | "passphrase_kdf"
  | "passphrase_wrap"
  | "recovery_wrap"
  | "initialize_rpc"
  | "setup_commit_reconciliation"
  | "expo_aes_key_import"
  | "expo_aes_gcm_encrypt"
  | "expo_aes_combined_output";

export type VaultSetupProgressStage = VaultSetupStage;

export type VaultSetupTimingEvent = {
  stage: VaultSetupStage;
  phase: "started" | "completed" | "failed";
  elapsedMs?: number;
};

type TimingSink = (event: VaultSetupTimingEvent) => void;

const safeTimingSink: TimingSink = event => {
  try { console.log("[vault][setup-timing]", event); } catch { /* Diagnostics must not affect Vault operations. */ }
};

export async function withVaultSetupTiming<T>(
  stage: VaultSetupStage,
  operation: () => Promise<T>,
  onProgress?: (stage: VaultSetupProgressStage) => void,
  sink: TimingSink = safeTimingSink,
): Promise<T> {
  if (onProgress) {
    try { onProgress(stage); } catch { /* Progress rendering must not alter cryptographic behavior. */ }
  }
  const startedAt = Date.now();
  const emit = (event: VaultSetupTimingEvent) => { try { sink(event); } catch { /* Diagnostics are best-effort. */ } };
  emit({ stage, phase: "started" });
  try {
    const result = await operation();
    emit({ stage, phase: "completed", elapsedMs: Math.max(0, Date.now() - startedAt) });
    return result;
  } catch (error) {
    emit({ stage, phase: "failed", elapsedMs: Math.max(0, Date.now() - startedAt) });
    throw error;
  }
}
