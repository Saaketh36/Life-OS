import test from "node:test";
import assert from "node:assert/strict";
import { createWebAuthStorage } from "../src/infrastructure/supabase/webAuthStorage.ts";
import { exchangeRecoveryCode, isRecoveryExchange, recoveryErrorMessage, removeRecoveryQuery } from "../src/features/auth/recoveryFlow.ts";

function memoryStorage() {
  const entries = new Map();
  return { getItem: key => entries.get(key) ?? null, setItem: (key, value) => entries.set(key, value), removeItem: key => entries.delete(key) };
}

test("PKCE verifier and flow index survive a different browser tab; session does not", async () => {
  const shared = memoryStorage();
  const tabA = createWebAuthStorage(memoryStorage(), shared);
  const tabB = createWebAuthStorage(memoryStorage(), shared);
  const slot = "sb-example-auth-token-flow-abc-code-verifier";
  const index = "sb-example-auth-token-flows-code-verifier";
  const session = "sb-example-auth-token";
  await tabA.setItem(slot, "verifier/recovery");
  await tabA.setItem(index, '["abc"]');
  await tabA.setItem(session, "session");
  assert.equal(await tabB.getItem(slot), "verifier/recovery");
  assert.equal(await tabB.getItem(index), '["abc"]');
  assert.equal(await tabB.getItem(session), null);
  await tabB.removeItem(slot);
  assert.equal(await tabA.getItem(slot), null);
});

test("only one recovery code exchange occurs across rerenders and remounts", async () => {
  let calls = 0;
  const auth = { exchangeCodeForSession: async (_code, options) => { calls++; assert.deepEqual(options, { flowId: "flow-1" }); return { data: { session: {}, redirectType: "recovery" }, error: null }; } };
  const [first, second] = await Promise.all([exchangeRecoveryCode(auth, "code-1", "flow-1"), exchangeRecoveryCode(auth, "code-1", "flow-1")]);
  assert.equal(calls, 1);
  assert.equal(first, second);
  assert.equal(isRecoveryExchange(first), true);
  await exchangeRecoveryCode(auth, "code-1", "flow-1");
  assert.equal(calls, 1);
});

test("normal sign-in and missing session never authorize password recovery", () => {
  assert.equal(isRecoveryExchange({ data: { session: {}, redirectType: "signup" }, error: null }), false);
  assert.equal(isRecoveryExchange({ data: { session: null, redirectType: "recovery" }, error: null }), false);
});

test("recovery errors are specific and never echo tokens", () => {
  assert.match(recoveryErrorMessage({ code: "pkce_code_verifier_not_found", message: "secret" }), /verifier is missing/);
  assert.match(recoveryErrorMessage({ code: "otp_expired" }), /expired/);
  assert.doesNotMatch(recoveryErrorMessage({ message: "sensitive-secret" }), /sensitive-secret/);
});

test("callback parameters are removed only when explicitly requested", () => {
  const original = new URL("http://localhost:8083/reset-password?code=secret&sb_flow_id=flow-1&keep=yes");
  assert.equal(original.searchParams.get("code"), "secret");
  const cleaned = new URL(removeRecoveryQuery(original));
  assert.equal(cleaned.searchParams.get("code"), null);
  assert.equal(cleaned.searchParams.get("sb_flow_id"), null);
  assert.equal(cleaned.searchParams.get("keep"), "yes");
});
