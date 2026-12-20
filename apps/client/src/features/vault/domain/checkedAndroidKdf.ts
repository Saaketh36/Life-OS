import { assertVaultKey, bytesToHex } from "./vaultCryptoProtocol.ts";
import { encodeUtf8 } from "./utf8.ts";

export interface AndroidKdf {
  derive(password: Uint8Array, salt: Uint8Array): Promise<Uint8Array>;
}

// Public test vector covers NFC, Indic vowel signs and supplementary characters.
// Never send user material to an Android provider that fails the cross-platform check.
const expected = "32c73b2c10b4249ae06c15738c71092bf44ae6ea31655fd32e2599554b3bdbde";
export function checkedAndroidKdf(provider: AndroidKdf) {
  let ready: Promise<void> | undefined;
  async function verify() {
    const sample = encodeUtf8("Vault café తెలుగు 🗝️");
    const salt = Uint8Array.from({ length: 16 }, (_, i) => i);
    const result = await provider.derive(sample, salt);
    try {
      assertVaultKey(result);
      if (bytesToHex(result) !== expected) throw new Error("VAULT_KDF_FAILED");
    } finally {
      if (result instanceof Uint8Array) result.fill(0);
    }
  }
  return async (password: Uint8Array, salt: Uint8Array) => {
    await (ready ??= verify());
    const result = await provider.derive(password, salt);
    try {
      assertVaultKey(result);
      return result;
    } catch {
      if (result instanceof Uint8Array) result.fill(0);
      throw new Error("VAULT_KDF_FAILED");
    }
  };
}
