import { requireNativeModule } from "expo";
import { Platform } from "react-native";
import { checkedAndroidKdf, type AndroidKdf } from "../domain/checkedAndroidKdf.ts";
import {
  AESEncryptionKey,
  AESSealedData,
  aesDecryptAsync,
  aesEncryptAsync,
  getRandomBytesAsync,
} from "expo-crypto";
import { pbkdf2Async } from "@noble/hashes/pbkdf2.js";
import { sha256 } from "@noble/hashes/sha2.js";
import {
  assertVaultKey,
  VAULT_GCM_NONCE_BYTES,
  VAULT_GCM_OVERHEAD_BYTES,
  VAULT_GCM_TAG_BYTES,
  VAULT_KDF_ITERATIONS,
  VAULT_KDF_SALT_BYTES,
  VAULT_MASTER_KEY_BYTES,
  type VaultCryptoPort,
} from "../domain/vaultCryptoProtocol";
import { encodeUtf8 } from "../domain/utf8.ts";
import { requestVaultRandomBytes, withVaultKeyCopy } from "../domain/vaultCryptoMemory.ts";
import { withVaultSetupTiming } from "../domain/vaultSetupDiagnostics.ts";

const MAX_PLAINTEXT_BYTES = 10_000_000;
const MAX_CIPHERTEXT_BYTES = MAX_PLAINTEXT_BYTES + VAULT_GCM_OVERHEAD_BYTES;

async function secureRandomBytes(length: number): Promise<Uint8Array> {
  return requestVaultRandomBytes(getRandomBytesAsync, length);
}

// Android exposes PBKDF2WithHmacSHA256 from API 26. Keep the portable path for older devices.
let nativeDerive: ReturnType<typeof checkedAndroidKdf> | undefined;

export const vaultCrypto: VaultCryptoPort = {
  async randomBytes(length) {
    return secureRandomBytes(length);
  },

  digestSha256(bytes) {
    if (!(bytes instanceof Uint8Array)) throw new Error("INVALID_VAULT_CRYPTO_INPUT");
    return sha256(bytes);
  },

  async derivePassphraseKey(passphrase, salt, iterations) {
    if (iterations !== VAULT_KDF_ITERATIONS || salt.length !== VAULT_KDF_SALT_BYTES) throw new Error("UNSUPPORTED_VAULT_KDF");
    const passwordBytes = encodeUtf8(passphrase.normalize("NFC"));
    try {
      if (Platform.OS === "android" && Number(Platform.Version) >= 26) {
        nativeDerive ??= checkedAndroidKdf(requireNativeModule<AndroidKdf>("LifeOSVaultKdf"));
        return await nativeDerive(passwordBytes, salt);
      }
      const derived = await pbkdf2Async(sha256, passwordBytes, salt, { c: iterations, dkLen: VAULT_MASTER_KEY_BYTES });
      try { assertVaultKey(derived); }
      catch {
        derived.fill(0);
        throw new Error("VAULT_KDF_FAILED");
      }
      return derived;
    } finally {
      passwordBytes.fill(0);
    }
  },

  async encryptAes256Gcm(key, plaintext, additionalData, diagnosticScope, onProgress) {
    assertVaultKey(key);
    if (!(plaintext instanceof Uint8Array)
      || plaintext.length > MAX_PLAINTEXT_BYTES || !(additionalData instanceof Uint8Array)) {
      throw new Error("INVALID_VAULT_CRYPTO_INPUT");
    }
    return withVaultKeyCopy(key, async rawKey => {
      let nonce: Uint8Array | undefined;
      try {
        const freshNonce = await secureRandomBytes(VAULT_GCM_NONCE_BYTES);
        nonce = freshNonce;
        const imported = diagnosticScope === "setup"
          ? await withVaultSetupTiming("expo_aes_key_import", () => AESEncryptionKey.import(rawKey), onProgress)
          : await AESEncryptionKey.import(rawKey);
        const encrypt = () => aesEncryptAsync(plaintext, imported, {
          nonce: { bytes: freshNonce },
          tagLength: VAULT_GCM_TAG_BYTES,
          additionalData,
        });
        const sealed = diagnosticScope === "setup"
          ? await withVaultSetupTiming("expo_aes_gcm_encrypt", encrypt, onProgress)
          : await encrypt();
        const combine = () => sealed.combined();
        const combined = diagnosticScope === "setup"
          ? await withVaultSetupTiming("expo_aes_combined_output", combine, onProgress)
          : await combine();
        if (!(combined instanceof Uint8Array) || combined.length !== plaintext.length + VAULT_GCM_OVERHEAD_BYTES) {
          throw new Error("VAULT_ENCRYPTION_FAILED");
        }
        return combined;
      } finally {
        nonce?.fill(0);
      }
    });
  },

  async decryptAes256Gcm(key, combined, additionalData) {
    assertVaultKey(key);
    if (!(combined instanceof Uint8Array)
      || combined.length < VAULT_GCM_OVERHEAD_BYTES || combined.length > MAX_CIPHERTEXT_BYTES
      || !(additionalData instanceof Uint8Array)) {
      throw new Error("INVALID_VAULT_CRYPTO_INPUT");
    }
    return withVaultKeyCopy(key, async rawKey => {
      const imported = await AESEncryptionKey.import(rawKey);
      const sealed = AESSealedData.fromCombined(combined, { ivLength: VAULT_GCM_NONCE_BYTES, tagLength: VAULT_GCM_TAG_BYTES });
      const plain = await aesDecryptAsync(sealed, imported, { output: "bytes", additionalData });
      if (!(plain instanceof Uint8Array)) throw new Error("VAULT_DECRYPTION_FAILED");
      if (plain.length !== combined.length - VAULT_GCM_OVERHEAD_BYTES) {
        plain.fill(0);
        throw new Error("VAULT_DECRYPTION_FAILED");
      }
      return plain;
    });
  },
};
