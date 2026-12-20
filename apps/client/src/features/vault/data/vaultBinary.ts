import { MAX_VAULT_FILE_BYTES } from "../domain/filePreflight.ts";
import { VAULT_GCM_OVERHEAD_BYTES } from "../domain/vaultCryptoProtocol.ts";

function checkSize(size: number) {
  if (!Number.isSafeInteger(size) || size <= VAULT_GCM_OVERHEAD_BYTES
      || size > MAX_VAULT_FILE_BYTES + VAULT_GCM_OVERHEAD_BYTES) {
    throw new Error("VAULT_CIPHERTEXT_SIZE_MISMATCH");
  }
}

// React Native rejects new Blob([arrayBuffer]). Send a private copy of the
// exact view so neither surrounding bytes nor later wipes affect the request.
export function vaultUploadBody(bytes: Uint8Array): ArrayBuffer {
  checkSize(bytes.byteLength);
  return new Uint8Array(bytes).buffer;
}

function readNativeBlob(blob: Blob): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    const fail = () => reject(new Error("VAULT_OBJECT_UNAVAILABLE"));
    reader.onerror = fail;
    reader.onabort = fail;
    reader.onload = () => reader.result instanceof ArrayBuffer ? resolve(reader.result) : fail();
    reader.readAsArrayBuffer(blob);
  });
}

export async function readVaultCiphertext(blob: Blob & { close?: () => void }): Promise<Uint8Array> {
  try {
    const size = blob.size;
    checkSize(size);
    const data = typeof blob.arrayBuffer === "function" ? await blob.arrayBuffer() : await readNativeBlob(blob);
    if (!(data instanceof ArrayBuffer) || data.byteLength !== size) {
      throw new Error("VAULT_CIPHERTEXT_SIZE_MISMATCH");
    }
    return new Uint8Array(data);
  } finally {
    blob.close?.();
  }
}
