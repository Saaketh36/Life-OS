import test from "node:test";
import assert from "node:assert/strict";
import { vaultStatus } from "../src/features/dashboard/vaultStatus.ts";

const usage = { configured: true, quota_bytes: 5000, committed_bytes: 1500,
  reserved_bytes: 100, available_bytes: 3400 };

test("Home exposes only aggregate usage and discards unrelated fields", () => {
  assert.deepEqual(vaultStatus({ ...usage, title: "Private", expiryDate: "2030-05-01", entries: [{}] }), {
    configured: true, summary: "1.5 kB used · 100 B reserved · 3.4 kB available",
  });
  assert.deepEqual(vaultStatus({ configured: false }), { configured: false });
  assert.deepEqual(vaultStatus({ ...usage, reserved_bytes: 0, available_bytes: 3500 }), {
    configured: true, summary: "1.5 kB used · 3.5 kB available",
  });
});

test("missing usage or inconsistent totals cannot appear as a new Vault", () => {
  for (const invalid of [null, {}, { ...usage, available_bytes: 3500 }, { ...usage, quota_bytes: -1 }]) {
    assert.throws(() => vaultStatus(invalid));
  }
});
