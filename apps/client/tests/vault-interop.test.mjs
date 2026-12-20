import assert from "node:assert/strict";
import { randomUUID, webcrypto } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createVaultService } from "../src/features/vault/data/vaultService.ts";
import { createTestBackend } from "./vault-test-backend.mjs";
import { cryptoPort } from "./vault-test-crypto.mjs";

const { subtle } = webcrypto;
const aesKey = (key, usage) => subtle.importKey("raw", key, "AES-GCM", false, [usage]);

// Independent implementation of the Vault wire format for cross-client regression.
const webPort = {
  ...cryptoPort,
  async derivePassphraseKey(passphrase, salt, iterations) {
    const bytes = new TextEncoder().encode(passphrase);
    try {
      const base = await subtle.importKey("raw", bytes, "PBKDF2", false, ["deriveBits"]);
      const params = { name: "PBKDF2", hash: "SHA-256", salt, iterations };
      return new Uint8Array(await subtle.deriveBits(params, base, 256));
    } finally {
      bytes.fill(0);
    }
  },
  async encryptAes256Gcm(key, plaintext, additionalData) {
    const iv = webcrypto.getRandomValues(new Uint8Array(12));
    const params = { name: "AES-GCM", iv, additionalData, tagLength: 128 };
    const sealed = await subtle.encrypt(params, await aesKey(key, "encrypt"), plaintext);
    const data = new Uint8Array(iv.length + sealed.byteLength);
    data.set(iv);
    data.set(new Uint8Array(sealed), iv.length);
    return data;
  },
  async decryptAes256Gcm(key, data, additionalData) {
    const params = { name: "AES-GCM", iv: data.subarray(0, 12), additionalData, tagLength: 128 };
    return new Uint8Array(await subtle.decrypt(params, await aesKey(key, "decrypt"), data.subarray(12)));
  },
};

test("independent Vault clients unlock the same envelope and exchange PDF, PNG and Unicode note", async t => {
  const owner = randomUUID();
  const backend = createTestBackend(owner);
  const first = createVaultService(backend, cryptoPort);
  const second = createVaultService(backend, webPort);
  const phrase = "synthetic café " + randomUUID();
  const { masterKey } = await first.initialize(phrase, owner);
  t.after(() => masterKey.fill(0));
  const { key } = await second.unlock(phrase.normalize("NFD"), owner);
  t.after(() => key.fill(0));
  assert.deepEqual(key, masterKey);
  for (const [filename, mimeType, fromWeb] of [
    ["vault-synthetic-one-page.pdf", "application/pdf", false],
    ["vault-synthetic-color-grid.png", "image/png", true],
    ["vault-synthetic-note.txt", "text/plain", false],
  ]) {
    const [sender, receiver, fromKey, toKey] = fromWeb
      ? [second, first, key, masterKey] : [first, second, masterKey, key];
    const note = mimeType === "text/plain";
    const bytes = new Uint8Array(await readFile(new URL("../../../docs/test-fixtures/" + filename, import.meta.url)));
    const prepared = await sender.prepareItem(owner, fromKey, bytes.slice(), {
      version: 1, title: "Café 🔐", fileName: note ? null : filename, mimeType,
      category: null, tags: [], expiryDate: null, updatedAt: new Date().toISOString(),
    }, note ? "note" : "document", null);
    try {
      await sender.uploadPrepared(prepared);
      const { entries } = await receiver.loadItems(owner, toKey);
      assert.equal(entries.length, 1);
      assert.equal(entries[0].metadata.title, "Café 🔐");
      const { row } = entries[0];
      const opened = await receiver.openItem(owner, toKey, row);
      try { assert.deepEqual(opened.plaintext, bytes); }
      finally { opened.plaintext.fill(0); }
      await receiver.deleteItem(owner, row);
      assert.equal(backend.state.objects.size, 0);
      assert.equal(backend.state.committed, 0);
      assert.equal(backend.state.reserved, 0);
    } finally {
      sender.wipePreparedItem(prepared);
    }
  }
});
