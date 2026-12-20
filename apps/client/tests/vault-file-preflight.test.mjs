import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { identifyVaultDocument, readSelectedDocument, MAX_VAULT_FILE_BYTES, preflightVaultFile } from "../src/features/vault/domain/filePreflight.ts";

const pdf = new TextEncoder().encode("%PDF-1.7\n");
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0x00]);
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function candidate(overrides = {}) {
  return { filename: "document.pdf", mimeType: "application/pdf", sizeBytes: 1024, prefix: pdf, ...overrides };
}

test("accepts allowlisted PDF, JPEG, and PNG signatures", () => {
  assert.deepEqual(preflightVaultFile(candidate()), { ok: true, mimeType: "application/pdf", sizeBytes: 1024 });
  assert.equal(preflightVaultFile(candidate({ filename: "photo.JPG", mimeType: "image/jpeg", prefix: jpeg })).ok, true);
  assert.equal(preflightVaultFile(candidate({ filename: "scan.png", mimeType: "image/png", prefix: png })).ok, true);
});

test("accepts exactly the configured per-file byte limit", () => {
  assert.equal(preflightVaultFile(candidate({ sizeBytes: MAX_VAULT_FILE_BYTES })).ok, true);
});

test("rejects unsupported extensions and MIME/extension mismatches", () => {
  assert.deepEqual(preflightVaultFile(candidate({ filename: "active.html", mimeType: "text/html" })), { ok: false, reason: "unsupported_type" });
  assert.deepEqual(preflightVaultFile(candidate({ filename: "image.png", mimeType: "application/pdf" })), { ok: false, reason: "type_mismatch" });
});

test("rejects invalid, zero, unsafe, and oversized byte lengths", () => {
  for (const sizeBytes of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(preflightVaultFile(candidate({ sizeBytes })).ok, false);
  }
  assert.deepEqual(preflightVaultFile(candidate({ sizeBytes: MAX_VAULT_FILE_BYTES + 1 })), { ok: false, reason: "file_too_large" });
});

test("rejects content whose signature does not match its declared file type", () => {
  assert.deepEqual(preflightVaultFile(candidate({ prefix: new TextEncoder().encode("not a pdf") })), { ok: false, reason: "signature_mismatch" });
  assert.deepEqual(preflightVaultFile(candidate({ filename: "photo.jpg", mimeType: "image/jpeg", prefix: png })), { ok: false, reason: "signature_mismatch" });
});

test("accepts a PDF header within its allowed bounded preamble and rejects one beyond it", () => {
  const preamble = new Uint8Array(1030);
  preamble.set(pdf, 1019);
  assert.equal(preflightVaultFile(candidate({ prefix: preamble })).ok, true);
  preamble.fill(0);
  preamble.set(pdf, 1020);
  assert.deepEqual(preflightVaultFile(candidate({ prefix: preamble })), { ok: false, reason: "signature_mismatch" });
});

test("rejects missing metadata without echoing filenames or file content", () => {
  const result = preflightVaultFile(candidate({ mimeType: undefined }));
  assert.deepEqual(result, { ok: false, reason: "invalid_metadata" });
});

test("Android display names and typed extensionless names pass byte checks with the test fixtures", async () => {
  for (const [fixture, name, mimeType] of [
    ["vault-synthetic-one-page.pdf", "LifeOSQA644e5b3bd14.pdf", "application/pdf"],
    ["vault-synthetic-color-grid.jpg", "photo.JPG", "image/jpeg"],
    ["vault-synthetic-color-grid.png", "photo.png", "image/png"],
  ]) {
    const bytes = await readFile(new URL("../../../docs/test-fixtures/" + fixture, import.meta.url));
    const title = name.split(".")[0];
    assert.deepEqual(identifyVaultDocument(name, mimeType), { title, fileName: name, mimeType });
    for (const displayName of [name, "12345"]) {
      const doc = identifyVaultDocument(displayName, mimeType);
      assert.equal(preflightVaultFile({ filename: doc.fileName, mimeType: doc.mimeType,
        sizeBytes: bytes.length, prefix: bytes.subarray(0, 1024) }).ok, true);
    }
  }
});

test("picker metadata cannot override unsupported types, unsafe names or mismatched bytes", () => {
  for (const name of ["12345", ".jpg", "image.heic", "photo.webp", "a/b.jpg", "file.constructor", "x".repeat(252) + ".pdf"]) {
    assert.equal(identifyVaultDocument(name), null);
  }
  assert.equal(identifyVaultDocument("photo.jpg", "image/png"), null);
  assert.equal(identifyVaultDocument("photo.heic", "image/jpeg"), null);
  const doc = identifyVaultDocument("12345", "image/jpeg");
  assert.deepEqual(preflightVaultFile(candidate({ filename: doc.fileName, mimeType: doc.mimeType, prefix: pdf })),
    { ok: false, reason: "signature_mismatch" });
});

test("reject unknown size, unsupported type and oversized selection before opening the provider", async () => {
  let reads = 0;
  const input = { name: "selected.pdf", size: 9, read: async () => { reads++; return pdf.slice(); } };
  for (const [fields, code] of [
    [{ size: undefined }, "VAULT_FILE_SIZE_UNKNOWN"],
    [{ size: NaN }, "VAULT_FILE_SIZE_UNKNOWN"],
    [{ size: 0 }, "VAULT_FILE_SIZE_LIMIT"],
    [{ size: MAX_VAULT_FILE_BYTES + 1 }, "VAULT_FILE_SIZE_LIMIT"],
    [{ name: "photo.webp" }, "VAULT_FILE_UNSUPPORTED_TYPE"],
  ]) {
    assert.deepEqual(await readSelectedDocument({ ...input, ...fields }), { ok: false, code });
  }
  assert.equal(reads, 0);
  const accepted = await readSelectedDocument(input);
  assert.equal(accepted.ok, true);
  assert.equal(reads, 1);
  assert.deepEqual(accepted.bytes, pdf);
});

test("selection changes discard bytes and provider errors expose no file path", async () => {
  const bytes = pdf.slice();
  const input = { name: "doc.pdf", size: bytes.length + 1, read: async () => bytes };
  assert.deepEqual(await readSelectedDocument(input), { ok: false, code: "VAULT_FILE_CHANGED" });
  assert.ok(bytes.every(byte => byte === 0));
  assert.deepEqual(await readSelectedDocument({ ...input, read: async () => { throw Error("private path"); } }),
    { ok: false, code: "VAULT_FILE_READ_FAILED" });
});
