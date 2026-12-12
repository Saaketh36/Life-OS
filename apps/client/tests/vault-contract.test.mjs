import test from "node:test";
import assert from "node:assert/strict";
import {
  isCompleteVaultList,
  parseVaultActivity,
  parseVaultEntries,
  parseVaultEntryMetadata,
  parseVaultEnvelope,
  parseVaultFolders,
  parseVaultUsage,
  searchableVaultText,
} from "../src/features/vault/domain/vaultContract.ts";
import { encodeUtf8 } from "../src/features/vault/domain/utf8.ts";
import { toBase64 } from "../src/features/vault/domain/vaultCryptoProtocol.ts";

const owner = "123e4567-e89b-42d3-a456-426614174000";
const id = "123e4567-e89b-42d3-b456-426614174001";
const encrypted = (length) => toBase64(new Uint8Array(length).fill(9));

test("Vault inventory requires an exact count before accepting a response", () => {
  assert.equal(isCompleteVaultList([], 0), true);
  assert.equal(isCompleteVaultList([entry()], 1), true);
  assert.equal(isCompleteVaultList([entry()], 2), false);
  assert.equal(isCompleteVaultList([], null), false);
});

function entry(overrides = {}) {
  return {
    id, folder_id: null, kind: "document", storage_key: `${owner}/${id}`,
    plaintext_bytes: "3", ciphertext_bytes: "31", accounted_bytes: "120",
    encrypted_metadata: encrypted(29), wrapped_data_key: encrypted(60), revision: "2",
    created_at: "2026-11-27T00:00:00Z", updated_at: "2026-11-27T00:00:01Z", ...overrides,
  };
}

test("Vault RPC contracts accept Supabase bigint strings and empty collections", () => {
  const rows = parseVaultEntries([entry()], owner);
  assert.equal(rows[0].plaintextBytes, 3);
  assert.equal(rows[0].revision, 2);
  assert.equal(parseVaultEntries([], owner).length, 0);
  assert.equal(parseVaultFolders([]).length, 0);
});

test("Vault activity exposes only approved labels and normalized times", () => {
  const event = { event: "entry_created", created_at: "2026-11-27T05:30:00+05:30", entry_id: id,
    title: "discarded private field" };
  assert.deepEqual(parseVaultActivity([event]), [{ label: "Item added", createdAt: "2026-11-27T00:00:00.000Z" }]);
  assert.deepEqual(parseVaultActivity([]), []);
  assert.throws(() => parseVaultActivity([{ ...event, event: "constructor" }]), /VAULT_RESPONSE_INVALID/);
  assert.throws(() => parseVaultActivity([{ ...event, created_at: "invalid" }]), /VAULT_RESPONSE_INVALID/);
  assert.throws(() => parseVaultActivity(Array(21).fill(event)), /VAULT_RESPONSE_INVALID/);
});

test("Vault contracts reject foreign object keys, malformed sizes and unexpected shapes", () => {
  assert.throws(() => parseVaultEntries([entry({ storage_key: "other-user/path" })], owner), /VAULT_RESPONSE_INVALID/);
  assert.throws(() => parseVaultEntries([entry({ ciphertext_bytes: "30" })], owner), /VAULT_RESPONSE_INVALID/);
  assert.throws(() => parseVaultEntries(null, owner), /VAULT_RESPONSE_INVALID/);
});

test("Vault envelope and quota response validate bounded integer values", () => {
  const parsed = parseVaultEnvelope({ version: 1, kdf: "pbkdf2-sha256", iterations: 600000,
    salt: encrypted(16), passphraseWrap: encrypted(60), recoveryWrap: encrypted(60), revision: "1" });
  assert.equal(parsed.revision, 1);
  assert.equal(parseVaultUsage({ configured: false }).availableBytes, 800_000_000);
  assert.deepEqual(parseVaultUsage({ configured: true, quota_bytes: "150", committed_bytes: "120", reserved_bytes: "30", available_bytes: "0" }),
    { configured: true, quotaBytes: 150, committedBytes: 120, reservedBytes: 30, availableBytes: 0 });
  assert.throws(() => parseVaultUsage({ configured: true, quota_bytes: 150, committed_bytes: 151, reserved_bytes: 0, available_bytes: 0 }), /VAULT_RESPONSE_INVALID/);
});

test("vault metadata decrypt contract keeps search fields client-side and validates dates", () => {
  const bytes = encodeUtf8(JSON.stringify({ version: 1, title: "Passport", fileName: "passport.pdf", mimeType: "application/pdf",
    category: "Identity", tags: ["travel"], expiryDate: "2028-02-29", favourite: true, updatedAt: "2026-11-27T00:00:00.000Z" }));
  const metadata = parseVaultEntryMetadata(bytes, "document");
  assert.match(searchableVaultText(metadata), /passport.*identity.*travel/);
  assert.equal(metadata.favourite, true);
  const invalidDate = encodeUtf8(JSON.stringify({ version: 1, title: "Passport", fileName: "passport.pdf", mimeType: "application/pdf",
    category: null, tags: [], expiryDate: "2027-02-29", updatedAt: "2026-11-27T00:00:00.000Z" }));
  assert.throws(() => parseVaultEntryMetadata(invalidDate, "document"), /VAULT_RESPONSE_INVALID/);
});
