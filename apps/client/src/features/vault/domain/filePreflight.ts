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

// Android document URIs can end in a numeric ID. Use only the picker display
// name and declared type. The byte signature must still pass preflight.
export function identifyVaultDocument(displayName: string, declaredType?: string | null) {
  const name = displayName.trim();
  if (!name || /[\\/\u0000-\u001f\u007f]/.test(name)) return null;
  const type = declaredType?.split(";")[0].trim().toLowerCase();
  const dot = name.lastIndexOf(".");
  const suffix = dot >= 0 ? name.slice(dot + 1).toLowerCase()
    : type === "application/pdf" ? "pdf" : type === "image/jpeg" ? "jpg" : type === "image/png" ? "png" : "";
  if (!Object.hasOwn(MIME_BY_EXTENSION, suffix)) return null;
  const mimeType = MIME_BY_EXTENSION[suffix];
  if (type && type !== "application/octet-stream" && type !== mimeType) return null;
  const fileName = dot >= 0 ? name : name + "." + suffix;
  const title = (dot >= 0 ? name.slice(0, dot) : name).trim().slice(0, 120);
  if (!title || fileName.length > 255) return null;
  return { title, fileName, mimeType };
}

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

export type SelectedDocument = {
  name: string;
  mimeType?: string;
  size?: number;
  read: () => Promise<Uint8Array>;
};

export async function readSelectedDocument(file: SelectedDocument) {
  const document = identifyVaultDocument(file.name, file.mimeType);
  if (!document) return { ok: false, code: "VAULT_FILE_UNSUPPORTED_TYPE" } as const;
  const size = file.size;
  if (typeof size !== "number" || !Number.isSafeInteger(size)) {
    return { ok: false, code: "VAULT_FILE_SIZE_UNKNOWN" } as const;
  }
  if (size < 1 || size > MAX_VAULT_FILE_BYTES) return { ok: false, code: "VAULT_FILE_SIZE_LIMIT" } as const;
  let bytes: Uint8Array;
  try {
    bytes = await file.read();
  } catch {
    return { ok: false, code: "VAULT_FILE_READ_FAILED" } as const;
  }
  if (bytes.length !== size) {
    bytes.fill(0);
    return { ok: false, code: "VAULT_FILE_CHANGED" } as const;
  }
  return { ok: true, bytes, document } as const;
}
