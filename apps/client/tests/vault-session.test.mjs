import test from "node:test";
import assert from "node:assert/strict";
import {
  clearVaultSensitiveDrafts,
  VAULT_SENSITIVE_DRAFT_FIELDS,
} from "../src/features/vault/domain/vaultSession.ts";

test("locking clears every plaintext and unlock secret draft", () => {
  const cleared = [];
  const setters = Object.fromEntries(VAULT_SENSITIVE_DRAFT_FIELDS.map(field => [
    field,
    value => {
      assert.equal(value, "");
      cleared.push(field);
    },
  ]));

  clearVaultSensitiveDrafts(setters);

  assert.deepEqual(cleared, [...VAULT_SENSITIVE_DRAFT_FIELDS]);
  assert.equal(new Set(cleared).size, VAULT_SENSITIVE_DRAFT_FIELDS.length);
});
