export const MAX_VAULT_FILE_BYTES = 10_000_000;

export type VaultMimeType = "application/pdf" | "image/jpeg" | "image/png";

export type VaultFileRejection =
  | "invalid_metadata"
  | "unsupported_type"
  | "type_mismatch"
  | "invalid_size"
  | "file_too_large"
  | "signature_mismatch";

export type VaultFilePreflightResult =
  | { ok: true; mimeType: VaultMimeType; sizeBytes: number }
  | { ok: false; reason: VaultFileRejection };

type Candidate = {
  filename: unknown;
  mimeType: unknown;
  sizeBytes: unknown;
  prefix: unknown;
};

const MIME_BY_EXTENSION: Record<string, VaultMimeType> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
};

function hasSignature(mimeType: VaultMimeType, prefix: Uint8Array): boolean {
  if (mimeType === "application/pdf") {
    // PDF permits a small preamble before its header; only inspect a bounded prefix.
    const lastHeaderStart = Math.min(prefix.length - 5, 1024 - 5);
    for (let index = 0; index <= lastHeaderStart; index += 1) {
      if (prefix[index] === 0x25 && prefix[index + 1] === 0x50 && prefix[index + 2] === 0x44
        && prefix[index + 3] === 0x46 && prefix[index + 4] === 0x2d) return true;
    }
    return false;
  }

  if (mimeType === "image/jpeg") {
    return prefix.length >= 3 && prefix[0] === 0xff && prefix[1] === 0xd8 && prefix[2] === 0xff;
  }

  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  return prefix.length >= png.length && png.every((byte, index) => prefix[index] === byte);
}

/**
 * Client-side upload preflight only. The server must independently verify the
 * stored object's size and content before marking a document ready.
 */
export function preflightVaultFile(candidate: Candidate): VaultFilePreflightResult {
  if (typeof candidate.filename !== "string" || typeof candidate.mimeType !== "string"
    || !(candidate.prefix instanceof Uint8Array)) {
    return { ok: false, reason: "invalid_metadata" };
  }

  if (typeof candidate.sizeBytes !== "number" || !Number.isSafeInteger(candidate.sizeBytes) || candidate.sizeBytes <= 0) {
    return { ok: false, reason: "invalid_size" };
  }
  if (candidate.sizeBytes > MAX_VAULT_FILE_BYTES) return { ok: false, reason: "file_too_large" };

  const basename = candidate.filename.split(/[\\/]/).at(-1) ?? "";
  const extension = basename.includes(".") ? basename.split(".").at(-1)?.toLowerCase() ?? "" : "";
  const expectedMime = MIME_BY_EXTENSION[extension];
  if (!expectedMime) return { ok: false, reason: "unsupported_type" };

  const mimeType = candidate.mimeType.split(";")[0].trim().toLowerCase();
  if (mimeType !== expectedMime) return { ok: false, reason: "type_mismatch" };
  if (!hasSignature(expectedMime, candidate.prefix)) return { ok: false, reason: "signature_mismatch" };

  return { ok: true, mimeType: expectedMime, sizeBytes: candidate.sizeBytes };
}
