import test from "node:test";
import assert from "node:assert/strict";
import { decodeUtf8, encodeUtf8 } from "../src/features/vault/domain/utf8.ts";
import { fromBase64, toBase64 } from "../src/features/vault/domain/vaultCryptoProtocol.ts";

test("Vault UTF-8 codec round-trips ASCII, composed Unicode and supplementary characters", () => {
  const value = "Vault résumé 🇮🇳 🔐";
  assert.equal(decodeUtf8(encodeUtf8(value)), value);
});

test("Vault UTF-8 codec preserves byte compatibility across decode buffers", () => {
  const value = "a".repeat(4095) + "🔐汉".repeat(3000) + "\ud800";
  const encoded = encodeUtf8(value);
  const native = new TextEncoder().encode(value);
  assert.deepEqual(encoded, native);
  assert.equal(decodeUtf8(encoded), new TextDecoder().decode(native));
});

test("Vault UTF-8 decoder rejects malformed and truncated byte sequences", () => {
  assert.throws(() => decodeUtf8(new Uint8Array([0xc0, 0x80])), /INVALID_UTF8/);
  assert.throws(() => decodeUtf8(new Uint8Array([0xe2, 0x82])), /INVALID_UTF8/);
  assert.throws(() => decodeUtf8(new Uint8Array([0xed, 0xa0, 0x80])), /INVALID_UTF8/);
});

test("Vault base64 encoding is canonical and byte exact", () => {
  assert.equal(toBase64(new Uint8Array([0, 1, 2, 253, 254, 255])), "AAEC/f7/");
  assert.deepEqual(fromBase64("AAEC/f7/"), new Uint8Array([0, 1, 2, 253, 254, 255]));
  assert.deepEqual(fromBase64("AQ=="), new Uint8Array([1]));
  assert.throws(() => fromBase64("AR=="), /INVALID_VAULT_ENVELOPE/);
});
