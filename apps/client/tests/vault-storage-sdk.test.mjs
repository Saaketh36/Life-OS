import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";
import { readVaultCiphertext, vaultUploadBody } from "../src/features/vault/data/vaultBinary.ts";
import { MAX_VAULT_FILE_BYTES } from "../src/features/vault/domain/filePreflight.ts";
import { VAULT_GCM_OVERHEAD_BYTES } from "../src/features/vault/domain/vaultCryptoProtocol.ts";

const hash = data => createHash("sha256").update(new Uint8Array(data)).digest("hex");

test("Storage SDK preserves a maximum-size binary view without constructing a native Blob", async t => {
  const key = randomUUID() + "/" + randomUUID();
  const bucket = "lifeos-vault";
  const source = new Uint8Array(MAX_VAULT_FILE_BYTES + VAULT_GCM_OVERHEAD_BYTES + 2);
  const view = source.subarray(1, -1);
  for (let i = 0; i < view.length; i++) view[i] = i & 255;
  const expected = hash(view);
  const requests = [];
  let stored;
  const client = createClient("https://lifeos.invalid", "synthetic-only", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      fetch: async (url, init) => {
        requests.push({ path: new URL(url).pathname, method: init.method, headers: new Headers(init.headers) });
        if (init.method === "POST") {
          stored = init.body;
          return Response.json({ Key: bucket + "/" + key });
        }
        return new Response(stored, { headers: { "content-type": "application/octet-stream" } });
      },
    },
  });
  const storage = client.storage.from(bucket);
  const original = globalThis.Blob;
  t.after(() => { globalThis.Blob = original; });
  globalThis.Blob = class extends original {
    constructor() { throw new Error("Native Blob construction from bytes is unavailable"); }
  };
  const body = vaultUploadBody(view);
  source.fill(0);
  const upload = await storage.upload(key, body, {
    contentType: "application/octet-stream", headers: { "cache-control": "no-store" }, upsert: false,
  });
  globalThis.Blob = original;
  assert.equal(upload.error, null);
  assert.equal(requests.length, 1);
  const post = requests[0];
  assert.equal(post.method, "POST");
  assert.equal(post.path, "/storage/v1/object/" + bucket + "/" + key);
  assert.equal(post.headers.get("content-type"), "application/octet-stream");
  assert.equal(post.headers.get("cache-control"), "no-store");
  assert.equal(post.headers.get("x-upsert"), "false");
  assert.ok(stored instanceof ArrayBuffer);
  assert.equal(stored.byteLength, view.byteLength);
  assert.equal(hash(stored), expected);
  const download = await storage.download(key);
  assert.equal(download.error, null);
  assert.equal(requests.length, 2);
  assert.equal(requests[1].method, "GET");
  assert.equal(requests[1].path, "/storage/v1/object/" + bucket + "/" + key);
  assert.equal(hash(await readVaultCiphertext(download.data)), expected);
  assert.throws(() => vaultUploadBody(source), /SIZE_MISMATCH/);
});
