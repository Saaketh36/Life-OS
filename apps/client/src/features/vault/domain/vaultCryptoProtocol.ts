import { decodeUtf8, encodeUtf8 } from "./utf8.ts";
import { withVaultSetupTiming, type VaultSetupProgressStage } from "./vaultSetupDiagnostics.ts";

export const VAULT_CRYPTO_VERSION = 1 as const;
export const VAULT_KDF = "pbkdf2-sha256" as const;
export const VAULT_KDF_ITERATIONS = 600_000;
export const VAULT_KDF_SALT_BYTES = 16;
export const VAULT_MASTER_KEY_BYTES = 32;
export const VAULT_RECOVERY_KEY_BYTES = 32;
export const VAULT_GCM_NONCE_BYTES = 12;
export const VAULT_GCM_TAG_BYTES = 16;
export const VAULT_GCM_OVERHEAD_BYTES = VAULT_GCM_NONCE_BYTES + VAULT_GCM_TAG_BYTES;
export const VAULT_MAX_METADATA_PLAINTEXT_BYTES = 16_384;
const BASE64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export type VaultKeyEnvelope = {
  version: typeof VAULT_CRYPTO_VERSION;
  kdf: typeof VAULT_KDF;
  iterations: typeof VAULT_KDF_ITERATIONS;
  salt: string;
  passphraseWrap: string;
  recoveryWrap: string;
};

/** Implemented by Expo Crypto + the vetted KDF adapter in the platform layer. */
export interface VaultCryptoPort {
  randomBytes(length: number): Promise<Uint8Array>;
  digestSha256(bytes: Uint8Array): Uint8Array;
  derivePassphraseKey(passphrase: string, salt: Uint8Array, iterations: number): Promise<Uint8Array>;
  encryptAes256Gcm(
    key: Uint8Array,
    plaintext: Uint8Array,
    additionalData: Uint8Array,
    diagnosticScope?: "setup",
    onProgress?: (stage: VaultSetupProgressStage) => void,
  ): Promise<Uint8Array>;
  decryptAes256Gcm(key: Uint8Array, combined: Uint8Array, additionalData: Uint8Array): Promise<Uint8Array>;
}

export type CreatedVaultKeys = {
  envelope: VaultKeyEnvelope;
  masterKey: Uint8Array;
  recoveryKey: string;
};

export type EncryptedVaultEntry = {
  payload: Uint8Array;
  metadata: Uint8Array;
  wrappedEntryKey: Uint8Array;
};

export function toBase64(bytes: Uint8Array): string {
  let output = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const hasB = i + 1 < bytes.length;
    const hasC = i + 2 < bytes.length;
    const b = hasB ? bytes[i + 1] : 0;
    const c = hasC ? bytes[i + 2] : 0;
    output += BASE64_ALPHABET[a >> 2]
      + BASE64_ALPHABET[((a & 3) << 4) | (b >> 4)]
      + (hasB ? BASE64_ALPHABET[((b & 15) << 2) | (c >> 6)] : "=")
      + (hasC ? BASE64_ALPHABET[c & 63] : "=");
  }
  return output;
}

export function fromBase64(value: string, maxBytes = 128): Uint8Array {
  if (typeof value !== "string" || value.length === 0 || value.length > Math.ceil(maxBytes * 4 / 3) + 4
    || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    throw new Error("INVALID_VAULT_ENVELOPE");
  }
  const padding = value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0;
  const output = new Uint8Array((value.length / 4) * 3 - padding);
  for (let input = 0, out = 0; input < value.length; input += 4) {
    const a = BASE64_ALPHABET.indexOf(value[input]);
    const b = BASE64_ALPHABET.indexOf(value[input + 1]);
    const c = value[input + 2] === "=" ? 0 : BASE64_ALPHABET.indexOf(value[input + 2]);
    const d = value[input + 3] === "=" ? 0 : BASE64_ALPHABET.indexOf(value[input + 3]);
    if (a < 0 || b < 0 || c < 0 || d < 0) throw new Error("INVALID_VAULT_ENVELOPE");
    if (out < output.length) output[out++] = (a << 2) | (b >> 4);
    if (out < output.length) output[out++] = ((b & 15) << 4) | (c >> 2);
    if (out < output.length) output[out++] = ((c & 3) << 6) | d;
  }
  if (output.length > maxBytes || toBase64(output) !== value) throw new Error("INVALID_VAULT_ENVELOPE");
  return output;
}

export function bytesToHex(bytes: Uint8Array): string {
  let output = "";
  for (const byte of bytes) output += byte.toString(16).padStart(2, "0");
  return output;
}

export function hexToBytes(value: string, expectedBytes: number): Uint8Array {
  if (typeof value !== "string" || value.length !== expectedBytes * 2 || !/^[0-9a-f]+$/i.test(value)) {
    throw new Error("INVALID_RECOVERY_KEY");
  }
  const output = new Uint8Array(expectedBytes);
  for (let index = 0; index < expectedBytes; index += 1) {
    output[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  }
  return output;
}

function context(ownerId: string, purpose: string): Uint8Array {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(ownerId)
    || !/^[a-z][a-z0-9:-]{0,63}$/.test(purpose)) throw new Error("INVALID_VAULT_CONTEXT");
  return encodeUtf8(`lifeos-vault:v${VAULT_CRYPTO_VERSION}:${ownerId.toLowerCase()}:${purpose}`);
}

function entryContext(ownerId: string, entryId: string, purpose: string): Uint8Array {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (!uuid.test(ownerId) || !uuid.test(entryId) || !/^[a-z][a-z0-9:-]{0,63}$/.test(purpose)) {
    throw new Error("INVALID_VAULT_CONTEXT");
  }
  return encodeUtf8(`lifeos-vault:v${VAULT_CRYPTO_VERSION}:${ownerId.toLowerCase()}:${entryId.toLowerCase()}:${purpose}`);
}

export function validateVaultPassphrase(passphrase: string): void {
  if (typeof passphrase !== "string") throw new Error("PASSPHRASE_REQUIREMENTS");
  const normalized = passphrase.normalize("NFC");
  const bytes = encodeUtf8(normalized);
  try {
    let characters = 0;
    for (const byte of bytes) if ((byte & 0xc0) !== 0x80) characters += 1;
    if (characters < 12 || bytes.length > 256) throw new Error("PASSPHRASE_REQUIREMENTS");
  } finally {
    bytes.fill(0);
  }
}

/** A cleared key buffer is invalid even if it still has the required length. */
export function assertVaultKey(key: Uint8Array): void {
  if (!(key instanceof Uint8Array) || key.length !== VAULT_MASTER_KEY_BYTES) throw new Error("INVALID_VAULT_KEY");
  let keyMaterial = 0;
  for (const byte of key) keyMaterial |= byte;
  if (keyMaterial === 0) throw new Error("INVALID_VAULT_KEY");
}

function validateEnvelope(envelope: VaultKeyEnvelope): void {
  if (!envelope || envelope.version !== VAULT_CRYPTO_VERSION || envelope.kdf !== VAULT_KDF
    || envelope.iterations !== VAULT_KDF_ITERATIONS) throw new Error("UNSUPPORTED_VAULT_ENVELOPE");
  const salt = fromBase64(envelope.salt, VAULT_KDF_SALT_BYTES);
  const passphraseWrap = fromBase64(envelope.passphraseWrap, VAULT_GCM_OVERHEAD_BYTES + VAULT_MASTER_KEY_BYTES);
  const recoveryWrap = fromBase64(envelope.recoveryWrap, VAULT_GCM_OVERHEAD_BYTES + VAULT_MASTER_KEY_BYTES);
  const valid = salt.length === VAULT_KDF_SALT_BYTES
    && passphraseWrap.length === VAULT_GCM_OVERHEAD_BYTES + VAULT_MASTER_KEY_BYTES
    && recoveryWrap.length === VAULT_GCM_OVERHEAD_BYTES + VAULT_MASTER_KEY_BYTES;
  salt.fill(0);
  passphraseWrap.fill(0);
  recoveryWrap.fill(0);
  if (!valid) throw new Error("INVALID_VAULT_ENVELOPE");
}

export async function createVaultKeys(
  ownerId: string,
  passphrase: string,
  crypto: VaultCryptoPort,
  onProgress?: (stage: VaultSetupProgressStage) => void,
  assertActive?: () => void,
): Promise<CreatedVaultKeys> {
  validateVaultPassphrase(passphrase);
  const passphraseContext = context(ownerId, "master:passphrase");
  const recoveryContext = context(ownerId, "master:recovery");
  let masterKey: Uint8Array | undefined;
  let recoveryBytes: Uint8Array | undefined;
  let salt: Uint8Array | undefined;
  let wrappingKey: Uint8Array | undefined;
  try {
    await withVaultSetupTiming("random_material", async () => {
      masterKey = await crypto.randomBytes(VAULT_MASTER_KEY_BYTES);
      recoveryBytes = await crypto.randomBytes(VAULT_RECOVERY_KEY_BYTES);
      salt = await crypto.randomBytes(VAULT_KDF_SALT_BYTES);
    }, onProgress);
    if (!masterKey || !recoveryBytes || !salt || masterKey.length !== VAULT_MASTER_KEY_BYTES
      || recoveryBytes.length !== VAULT_RECOVERY_KEY_BYTES || salt.length !== VAULT_KDF_SALT_BYTES) {
      throw new Error("SECURE_RANDOM_UNAVAILABLE");
    }
    const generatedMasterKey = masterKey;
    const generatedRecoveryBytes = recoveryBytes;
    const generatedSalt = salt;
    assertVaultKey(generatedMasterKey);
    assertVaultKey(generatedRecoveryBytes);
    assertActive?.();
    wrappingKey = await withVaultSetupTiming("passphrase_kdf",
      () => crypto.derivePassphraseKey(passphrase.normalize("NFC"), generatedSalt, VAULT_KDF_ITERATIONS), onProgress);
    assertActive?.();
    assertVaultKey(wrappingKey);
    const passphraseWrap = await withVaultSetupTiming("passphrase_wrap",
      () => crypto.encryptAes256Gcm(wrappingKey!, generatedMasterKey, passphraseContext, "setup", onProgress), onProgress);
    assertActive?.();
    const recoveryWrap = await withVaultSetupTiming("recovery_wrap",
      () => crypto.encryptAes256Gcm(generatedRecoveryBytes, generatedMasterKey, recoveryContext, "setup", onProgress), onProgress);
    const envelope: VaultKeyEnvelope = {
      version: VAULT_CRYPTO_VERSION,
      kdf: VAULT_KDF,
      iterations: VAULT_KDF_ITERATIONS,
      salt: toBase64(generatedSalt),
      passphraseWrap: toBase64(passphraseWrap),
      recoveryWrap: toBase64(recoveryWrap),
    };
    validateEnvelope(envelope);
    return { envelope, masterKey: generatedMasterKey, recoveryKey: bytesToHex(generatedRecoveryBytes) };
  } catch (error) {
    masterKey?.fill(0);
    throw error;
  } finally {
    wrappingKey?.fill(0);
    recoveryBytes?.fill(0);
    salt?.fill(0);
  }
}

export async function rewrapVaultKeys(ownerId: string, masterKey: Uint8Array, passphrase: string, crypto: VaultCryptoPort): Promise<CreatedVaultKeys> {
  assertVaultKey(masterKey);
  validateVaultPassphrase(passphrase);
  const passphraseContext = context(ownerId, "master:passphrase");
  const recoveryContext = context(ownerId, "master:recovery");
  const stableMasterKey = new Uint8Array(masterKey);
  let recoveryBytes: Uint8Array | undefined;
  let salt: Uint8Array | undefined;
  let wrappingKey: Uint8Array | undefined;
  try {
    recoveryBytes = await crypto.randomBytes(VAULT_RECOVERY_KEY_BYTES);
    salt = await crypto.randomBytes(VAULT_KDF_SALT_BYTES);
    if (recoveryBytes.length !== VAULT_RECOVERY_KEY_BYTES || salt.length !== VAULT_KDF_SALT_BYTES) throw new Error("SECURE_RANDOM_UNAVAILABLE");
    assertVaultKey(recoveryBytes);
    wrappingKey = await crypto.derivePassphraseKey(passphrase.normalize("NFC"), salt, VAULT_KDF_ITERATIONS);
    assertVaultKey(wrappingKey);
    assertVaultKey(masterKey);
    const passphraseWrap = await crypto.encryptAes256Gcm(wrappingKey, stableMasterKey, passphraseContext);
    assertVaultKey(masterKey);
    const recoveryWrap = await crypto.encryptAes256Gcm(recoveryBytes, stableMasterKey, recoveryContext);
    assertVaultKey(masterKey);
    if (passphraseWrap.length !== VAULT_GCM_OVERHEAD_BYTES + VAULT_MASTER_KEY_BYTES
      || recoveryWrap.length !== VAULT_GCM_OVERHEAD_BYTES + VAULT_MASTER_KEY_BYTES) throw new Error("UNEXPECTED_VAULT_CIPHERTEXT_SIZE");
    const envelope: VaultKeyEnvelope = { version: VAULT_CRYPTO_VERSION, kdf: VAULT_KDF, iterations: VAULT_KDF_ITERATIONS,
      salt: toBase64(salt), passphraseWrap: toBase64(passphraseWrap), recoveryWrap: toBase64(recoveryWrap) };
    return { envelope, masterKey: stableMasterKey, recoveryKey: bytesToHex(recoveryBytes) };
  } catch (error) {
    stableMasterKey.fill(0);
    throw error;
  } finally {
    recoveryBytes?.fill(0);
    salt?.fill(0);
    wrappingKey?.fill(0);
  }
}

export async function unlockVaultWithPassphrase(ownerId: string, passphrase: string, envelope: VaultKeyEnvelope, crypto: VaultCryptoPort): Promise<Uint8Array> {
  validateEnvelope(envelope);
  validateVaultPassphrase(passphrase);
  const salt = fromBase64(envelope.salt, VAULT_KDF_SALT_BYTES);
  const wrapped = fromBase64(envelope.passphraseWrap, VAULT_GCM_OVERHEAD_BYTES + VAULT_MASTER_KEY_BYTES);
  let wrappingKey: Uint8Array | undefined;
  let masterKey: Uint8Array | undefined;
  try {
    wrappingKey = await crypto.derivePassphraseKey(passphrase.normalize("NFC"), salt, envelope.iterations);
    assertVaultKey(wrappingKey);
    masterKey = await crypto.decryptAes256Gcm(wrappingKey, wrapped, context(ownerId, "master:passphrase"));
    assertVaultKey(masterKey);
    return masterKey;
  } catch {
    masterKey?.fill(0);
    throw new Error("VAULT_UNLOCK_FAILED");
  } finally {
    salt.fill(0);
    wrapped.fill(0);
    wrappingKey?.fill(0);
  }
}

export async function unlockVaultWithRecoveryKey(ownerId: string, recoveryKey: string, envelope: VaultKeyEnvelope, crypto: VaultCryptoPort): Promise<Uint8Array> {
  validateEnvelope(envelope);
  const recoveryBytes = hexToBytes(recoveryKey, VAULT_RECOVERY_KEY_BYTES);
  let wrapped: Uint8Array | undefined;
  let masterKey: Uint8Array | undefined;
  try {
    assertVaultKey(recoveryBytes);
    wrapped = fromBase64(envelope.recoveryWrap, VAULT_GCM_OVERHEAD_BYTES + VAULT_MASTER_KEY_BYTES);
    masterKey = await crypto.decryptAes256Gcm(recoveryBytes, wrapped, context(ownerId, "master:recovery"));
    assertVaultKey(masterKey);
    return masterKey;
  } catch {
    masterKey?.fill(0);
    throw new Error("VAULT_RECOVERY_FAILED");
  } finally {
    recoveryBytes.fill(0);
    wrapped?.fill(0);
  }
}

export async function encryptVaultEntry(
  ownerId: string,
  entryId: string,
  masterKey: Uint8Array,
  plaintext: Uint8Array,
  metadataJson: Uint8Array,
  crypto: VaultCryptoPort,
): Promise<EncryptedVaultEntry> {
  assertVaultKey(masterKey);
  if (!(plaintext instanceof Uint8Array) || !(metadataJson instanceof Uint8Array)) throw new Error("INVALID_VAULT_INPUT");
  if (plaintext.length < 1 || plaintext.length > 10_000_000) throw new Error("VAULT_FILE_SIZE_LIMIT");
  if (metadataJson.length < 1 || metadataJson.length > VAULT_MAX_METADATA_PLAINTEXT_BYTES) throw new Error("VAULT_METADATA_TOO_LARGE");
  const payloadContext = entryContext(ownerId, entryId, "payload");
  const metadataContext = entryContext(ownerId, entryId, "metadata");
  const entryKeyContext = entryContext(ownerId, entryId, "entry-key");
  const entryKey = await crypto.randomBytes(VAULT_MASTER_KEY_BYTES);
  try {
    assertVaultKey(entryKey);
    assertVaultKey(masterKey);
    const payload = await crypto.encryptAes256Gcm(entryKey, plaintext, payloadContext);
    assertVaultKey(masterKey);
    const metadata = await crypto.encryptAes256Gcm(masterKey, metadataJson, metadataContext);
    assertVaultKey(masterKey);
    const wrappedEntryKey = await crypto.encryptAes256Gcm(masterKey, entryKey, entryKeyContext);
    assertVaultKey(masterKey);
    if (payload.length !== plaintext.length + VAULT_GCM_OVERHEAD_BYTES
      || metadata.length !== metadataJson.length + VAULT_GCM_OVERHEAD_BYTES
      || wrappedEntryKey.length !== VAULT_MASTER_KEY_BYTES + VAULT_GCM_OVERHEAD_BYTES) {
      throw new Error("UNEXPECTED_VAULT_CIPHERTEXT_SIZE");
    }
    return { payload, metadata, wrappedEntryKey };
  } finally {
    entryKey.fill(0);
  }
}

export async function decryptVaultEntry(
  ownerId: string,
  entryId: string,
  masterKey: Uint8Array,
  encrypted: EncryptedVaultEntry,
  crypto: VaultCryptoPort,
): Promise<{ plaintext: Uint8Array; metadataJson: Uint8Array }> {
  assertVaultKey(masterKey);
  let entryKey: Uint8Array | undefined;
  let plaintext: Uint8Array | undefined;
  let metadataJson: Uint8Array | undefined;
  try {
    entryKey = await crypto.decryptAes256Gcm(masterKey, encrypted.wrappedEntryKey, entryContext(ownerId, entryId, "entry-key"));
    assertVaultKey(entryKey);
    assertVaultKey(masterKey);
    plaintext = await crypto.decryptAes256Gcm(entryKey, encrypted.payload, entryContext(ownerId, entryId, "payload"));
    assertVaultKey(masterKey);
    metadataJson = await decryptVaultMetadata(ownerId, entryId, masterKey, encrypted.metadata, crypto);
    assertVaultKey(masterKey);
    return { plaintext, metadataJson };
  } catch {
    plaintext?.fill(0);
    metadataJson?.fill(0);
    throw new Error("VAULT_ENTRY_DECRYPT_FAILED");
  } finally {
    entryKey?.fill(0);
  }
}

export async function decryptVaultMetadata(
  ownerId: string,
  entryId: string,
  masterKey: Uint8Array,
  encryptedMetadata: Uint8Array,
  crypto: VaultCryptoPort,
): Promise<Uint8Array> {
  assertVaultKey(masterKey);
  if (!(encryptedMetadata instanceof Uint8Array) || encryptedMetadata.length <= VAULT_GCM_OVERHEAD_BYTES
    || encryptedMetadata.length > VAULT_MAX_METADATA_PLAINTEXT_BYTES + VAULT_GCM_OVERHEAD_BYTES) {
    throw new Error("INVALID_VAULT_METADATA");
  }
  let plain: Uint8Array | undefined;
  try {
    plain = await crypto.decryptAes256Gcm(masterKey, encryptedMetadata, entryContext(ownerId, entryId, "metadata"));
    assertVaultKey(masterKey);
    if (plain.length !== encryptedMetadata.length - VAULT_GCM_OVERHEAD_BYTES) throw new Error("VAULT_METADATA_DECRYPT_FAILED");
    return plain;
  } catch {
    plain?.fill(0);
    throw new Error("VAULT_METADATA_DECRYPT_FAILED");
  }
}

export async function encryptVaultMetadata(
  ownerId: string,
  entryId: string,
  masterKey: Uint8Array,
  metadataJson: Uint8Array,
  crypto: VaultCryptoPort,
  purpose = "metadata",
): Promise<Uint8Array> {
  assertVaultKey(masterKey);
  if (!(metadataJson instanceof Uint8Array) || metadataJson.length < 1 || metadataJson.length > VAULT_MAX_METADATA_PLAINTEXT_BYTES) {
    throw new Error("VAULT_METADATA_TOO_LARGE");
  }
  const aad = entryContext(ownerId, entryId, purpose);
  const encrypted = await crypto.encryptAes256Gcm(masterKey, metadataJson, aad);
  assertVaultKey(masterKey);
  if (encrypted.length !== metadataJson.length + VAULT_GCM_OVERHEAD_BYTES) throw new Error("UNEXPECTED_VAULT_CIPHERTEXT_SIZE");
  return encrypted;
}

export async function encryptVaultFolderName(
  ownerId: string,
  folderId: string,
  masterKey: Uint8Array,
  name: string,
  crypto: VaultCryptoPort,
): Promise<Uint8Array> {
  const normalized = name.trim();
  if (normalized.length < 1 || normalized.length > 120 || /[\u0000-\u001f\u007f]/.test(normalized)) throw new Error("INVALID_VAULT_FOLDER");
  const bytes = encodeUtf8(normalized);
  try {
    return await encryptVaultMetadata(ownerId, folderId, masterKey, bytes, crypto, "folder:name");
  } finally {
    bytes.fill(0);
  }
}

export async function decryptVaultFolderName(
  ownerId: string,
  folderId: string,
  masterKey: Uint8Array,
  encryptedName: Uint8Array,
  crypto: VaultCryptoPort,
): Promise<string> {
  let plain: Uint8Array | undefined;
  try {
    assertVaultKey(masterKey);
    plain = await crypto.decryptAes256Gcm(masterKey, encryptedName, entryContext(ownerId, folderId, "folder:name"));
    assertVaultKey(masterKey);
    const name = decodeUtf8(plain);
    if (!name.trim() || name.length > 120 || /[\u0000-\u001f\u007f]/.test(name)) throw new Error("INVALID_VAULT_FOLDER");
    return name;
  } catch {
    throw new Error("VAULT_FOLDER_DECRYPT_FAILED");
  } finally {
    plain?.fill(0);
  }
}

export function wipeVaultKey(key: Uint8Array | null | undefined): void {
  key?.fill(0);
}

