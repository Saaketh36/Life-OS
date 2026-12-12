/** Run platform key operations with a temporary key copy that is wiped on every exit path. */
export async function withVaultKeyCopy<T>(key: Uint8Array, operation: (copy: Uint8Array) => Promise<T>): Promise<T> {
  if (!(key instanceof Uint8Array) || key.length === 0) throw new Error("INVALID_VAULT_CRYPTO_INPUT");
  const copy = new Uint8Array(key);
  try { return await operation(copy); }
  finally { copy.fill(0); }
}

/** Fail closed if the platform CSPRNG returns an invalid byte array or length. */
export async function requestVaultRandomBytes(source: (length: number) => Promise<unknown>, length: number): Promise<Uint8Array> {
  if (!Number.isSafeInteger(length) || length < 1 || length > 1024) throw new Error("SECURE_RANDOM_UNAVAILABLE");
  const output = await source(length);
  if (!(output instanceof Uint8Array) || output.length !== length) throw new Error("SECURE_RANDOM_UNAVAILABLE");
  return output;
}
