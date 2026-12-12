declare module "@noble/hashes/pbkdf2.js" {
  export function pbkdf2Async(
    hash: (message: Uint8Array) => Uint8Array,
    password: Uint8Array,
    salt: Uint8Array,
    options: { c: number; dkLen: number },
  ): Promise<Uint8Array>;
}

declare module "@noble/hashes/sha2.js" {
  export function sha256(message: Uint8Array): Uint8Array;
}
