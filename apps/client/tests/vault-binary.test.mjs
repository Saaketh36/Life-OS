import test from "node:test";
import assert from "node:assert/strict";
import { readVaultCiphertext, vaultUploadBody } from "../src/features/vault/data/vaultBinary.ts";

test("binary upload isolates the selected range and survives disposal of the source", () => {
  const buffer = Buffer.alloc(80, 71);
  const view = buffer.subarray(13, 64);
  view.fill(23);
  const copy = vaultUploadBody(view);
  buffer.fill(0);
  assert.ok(copy instanceof ArrayBuffer);
  assert.deepEqual(new Uint8Array(copy), new Uint8Array(51).fill(23));
  assert.throws(() => vaultUploadBody(new Uint8Array(28)), /SIZE_MISMATCH/);
});

test("web Blob bytes survive the Storage transport without conversion", async () => {
  const bytes = Uint8Array.from({ length: 512 }, (_, i) => i);
  const blob = new Blob([vaultUploadBody(bytes)]);
  assert.deepEqual(await readVaultCiphertext(blob), bytes);
});

test("native FileReader handles success, abort, failure and short data, closing every Blob", async () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "FileReader");
  const payload = new Uint8Array(77).fill(253);
  let reads = 0;
  let closed = 0;
  class Reader {
    readAsArrayBuffer(blob) {
      reads++;
      queueMicrotask(() => {
        this.result = payload.buffer.slice(0);
        this[blob.event]();
      });
    }
  }
  Object.defineProperty(globalThis, "FileReader", { configurable: true, value: Reader });
  const blob = (event, size = payload.length) => ({ size, event, close() { closed++; } });
  try {
    assert.deepEqual(await readVaultCiphertext(blob("onload")), payload);
    for (const event of ["onerror", "onabort"]) {
      await assert.rejects(readVaultCiphertext(blob(event)), /UNAVAILABLE/);
    }
    await assert.rejects(readVaultCiphertext(blob("onload", 78)), /SIZE_MISMATCH/);
    for (const size of [28, 10_000_029, NaN, -1]) {
      await assert.rejects(readVaultCiphertext(blob("onload", size)), /SIZE_MISMATCH/);
    }
    assert.equal(reads, 4);
    assert.equal(closed, 8);
  } finally {
    if (original) Object.defineProperty(globalThis, "FileReader", original);
    else delete globalThis.FileReader;
  }
});
