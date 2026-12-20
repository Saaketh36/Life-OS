import test from "node:test";
import assert from "node:assert/strict";
import { pbkdf2Sync } from "node:crypto";
import { checkedAndroidKdf } from "../src/features/vault/domain/checkedAndroidKdf.ts";
import { pbkdf2Async } from "@noble/hashes/pbkdf2.js";
import { sha256 } from "@noble/hashes/sha2.js";

const salt = Uint8Array.from({ length: 16 }, (_, i) => 15 - i);
const input = new TextEncoder().encode("Synthetic Å cafe\u0301 🗝".normalize("NFC"));
test("independent PBKDF2 provider passes public check once and matches the portable Vault path", async () => {
  const outputs = [];
  const derive = checkedAndroidKdf({
    async derive(bytes, salt) {
      const out = new Uint8Array(pbkdf2Sync(bytes, salt, 600000, 32, "sha256"));
      outputs.push(out);
      return out;
    },
  });
  const [a, b] = await Promise.all([derive(input, salt), derive(input, salt)]);
  assert.equal(outputs.length, 3);
  assert.ok(outputs[0].every((v) => v === 0));
  assert.deepEqual(a, b);
  assert.deepEqual(a, await pbkdf2Async(sha256, input, salt, { c: 600000, dkLen: 32 }));
});
test("incorrect provider cannot receive private inputs or bypass verification on retry", async () => {
  let calls = 0;
  const invalid = new Uint8Array(32).fill(1);
  const derive = checkedAndroidKdf({
    async derive(bytes) {
      calls++;
      assert.notDeepEqual(bytes, input);
      return invalid;
    },
  });
  await assert.rejects(derive(input, salt), /VAULT_KDF_FAILED/);
  await assert.rejects(derive(input, salt), /VAULT_KDF_FAILED/);
  assert.equal(calls, 1);
  assert.ok(invalid.every((v) => v === 0));
});
test("rejects malformed provider output after a correct public result", async () => {
  const short = new Uint8Array(12).fill(5);
  const derive = checkedAndroidKdf({
    async derive(bytes, salt) {
      return bytes === input ? short : pbkdf2Sync(bytes, salt, 600000, 32, "sha256");
    },
  });
  await assert.rejects(derive(input, salt), /VAULT_KDF_FAILED/);
  assert.ok(short.every((v) => v === 0));
});
