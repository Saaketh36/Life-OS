import { randomBytes, pbkdf2Sync, createCipheriv, createDecipheriv, createHash } from "node:crypto";
import { VAULT_GCM_OVERHEAD_BYTES } from "../src/features/vault/domain/vaultCryptoProtocol.ts";

export const cryptoPort = {
  async randomBytes(length) { return new Uint8Array(randomBytes(length)); },
  digestSha256(bytes) { return new Uint8Array(createHash("sha256").update(bytes).digest()); },
  async derivePassphraseKey(passphrase, salt, iterations) { return new Uint8Array(pbkdf2Sync(passphrase, salt, iterations, 32, "sha256")); },
  async encryptAes256Gcm(key, plain, aad) {
    const nonce = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, nonce, { authTagLength: 16 }); cipher.setAAD(aad);
    return new Uint8Array(Buffer.concat([nonce, cipher.update(plain), cipher.final(), cipher.getAuthTag()]));
  },
  async decryptAes256Gcm(key, combined, aad) {
    if (combined.length < VAULT_GCM_OVERHEAD_BYTES) throw new Error("bad ciphertext");
    const decipher = createDecipheriv("aes-256-gcm", key, combined.subarray(0, 12), { authTagLength: 16 });
    decipher.setAAD(aad); decipher.setAuthTag(combined.subarray(-16));
    return new Uint8Array(Buffer.concat([decipher.update(combined.subarray(12, -16)), decipher.final()]));
  },
};
