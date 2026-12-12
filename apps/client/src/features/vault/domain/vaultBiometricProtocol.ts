import { assertVaultKey, bytesToHex, hexToBytes, VAULT_MASTER_KEY_BYTES, type VaultKeyEnvelope, wipeVaultKey } from "./vaultCryptoProtocol.ts";

type BiometricOptions = { requireAuthentication: true; authenticationPrompt: string; keychainService?: string };
export type VaultSecureStorePort = {
  canUseBiometricAuthentication(): boolean;
  getItemAsync(key: string, options: BiometricOptions): Promise<string | null>;
  setItemAsync(key: string, value: string, options: BiometricOptions): Promise<void>;
  deleteItemAsync(key: string, options?: Pick<BiometricOptions, "keychainService">): Promise<void>;
};

export function vaultBiometricEnvelopeBinding(revision: number, envelope: VaultKeyEnvelope): string {
  if (!Number.isSafeInteger(revision) || revision < 1) throw new Error("INVALID_VAULT_ENVELOPE_REVISION");
  return `${revision}:${envelope.version}:${envelope.kdf}:${envelope.iterations}:${envelope.salt}:${envelope.passphraseWrap}:${envelope.recoveryWrap}:`;
}

export function createVaultBiometricStore(platform: string, store: VaultSecureStorePort) {
  const keyFor = (ownerId: string) => {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(ownerId)) throw new Error("INVALID_VAULT_OWNER");
    return `lifeos-vault-v1-${ownerId.toLowerCase()}`;
  };
  const options: BiometricOptions = { requireAuthentication: true, authenticationPrompt: "Unlock your LifeOS Vault", keychainService: "lifeos-vault" };
  const isNative = platform === "android" || platform === "ios";
  const isAvailable = () => isNative && store.canUseBiometricAuthentication();
  let writeGeneration = 0;
  let pendingWrites = Promise.resolve();
  function write(action: () => Promise<void>): Promise<void> {
    writeGeneration += 1;
    const result = pendingWrites.then(action);
    pendingWrites = result.catch(() => undefined);
    return result;
  }

  return {
    isAvailable,
    async save(ownerId: string, envelopeRevision: number, envelope: VaultKeyEnvelope, key: Uint8Array) {
      const storageKey = keyFor(ownerId);
      const prefix = vaultBiometricEnvelopeBinding(envelopeRevision, envelope);
      if (!isAvailable()) throw new Error("VAULT_BIOMETRIC_UNAVAILABLE");
      await write(async () => {
        assertVaultKey(key);
        try { await store.setItemAsync(storageKey, prefix + bytesToHex(key), options); }
        catch { throw new Error("VAULT_BIOMETRIC_SAVE_FAILED"); }
      });
    },
    async unlock(ownerId: string, envelopeRevision: number, envelope: VaultKeyEnvelope): Promise<Uint8Array | null> {
      const storageKey = keyFor(ownerId);
      const prefix = vaultBiometricEnvelopeBinding(envelopeRevision, envelope);
      if (!isAvailable()) throw new Error("VAULT_BIOMETRIC_UNAVAILABLE");
      const generation = writeGeneration;
      await pendingWrites;
      if (generation !== writeGeneration) return null;
      let stored: string | null;
      try { stored = await store.getItemAsync(storageKey, options); }
      catch { throw new Error("VAULT_BIOMETRIC_UNLOCK_FAILED"); }
      if (generation !== writeGeneration || stored === null || !stored.startsWith(prefix)) return null;
      let key: Uint8Array | undefined;
      try {
        key = hexToBytes(stored.slice(prefix.length), VAULT_MASTER_KEY_BYTES);
        assertVaultKey(key);
        return key;
      } catch {
        wipeVaultKey(key);
        throw new Error("VAULT_BIOMETRIC_KEY_INVALID");
      }
    },
    async remove(ownerId: string) {
      const storageKey = keyFor(ownerId);
      if (!isNative) return;
      await write(async () => {
        try { await store.deleteItemAsync(storageKey, { keychainService: options.keychainService }); }
        catch { throw new Error("VAULT_BIOMETRIC_REMOVE_FAILED"); }
      });
    },
  };
}
