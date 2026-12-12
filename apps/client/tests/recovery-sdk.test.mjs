import test from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import { createWebAuthStorage } from "../src/infrastructure/supabase/webAuthStorage.ts";
import { recoveryRequestErrorMessage } from "../src/features/auth/recoveryRequestError.ts";

function memoryStorage() {
  const entries = new Map();
  return { getItem: key => entries.get(key) ?? null, setItem: (key, value) => entries.set(key, value), removeItem: key => entries.delete(key) };
}

test("Supabase PKCE recovery exchanges from another tab and emits PASSWORD_RECOVERY", async () => {
  const shared = memoryStorage();
  let recoverCalls = 0;
  let exchangeCalls = 0;
  const fetch = async (input, options) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/auth/v1/recover")) {
      recoverCalls++;
      const body = JSON.parse(options.body);
      assert.equal(body.email, "test@example.invalid");
      assert.equal(body.code_challenge_method, "s256");
      return new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (url.pathname.endsWith("/auth/v1/token") && url.searchParams.get("grant_type") === "pkce") {
      exchangeCalls++;
      const body = JSON.parse(options.body);
      assert.equal(body.auth_code, "fake-single-use-code");
      assert.equal(typeof body.code_verifier, "string");
      assert.ok(body.code_verifier.length >= 43);
      return Response.json({ access_token: "fake-token", token_type: "bearer", expires_in: 3600, refresh_token: "fake-refresh", user: { id: "fake-id", aud: "authenticated", role: "authenticated", email: "test@example.invalid", app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() } });
    }
    throw new Error("Unexpected fake request");
  };
  function client() {
    return createClient("https://example.supabase.co", "fake-public-key", {
      global: { fetch },
      auth: { flowType: "pkce", detectSessionInUrl: false, persistSession: true, autoRefreshToken: false, storage: createWebAuthStorage(memoryStorage(), shared) },
    });
  }
  const origin = client();
  const requested = await origin.auth.resetPasswordForEmail("test@example.invalid", { redirectTo: "http://localhost:8083/reset-password" });
  assert.equal(requested.error, null);
  assert.equal(JSON.parse(shared.getItem("sb-example-auth-token-code-verifier")).endsWith("/recovery"), true);
  const callback = client();
  const events = [];
  const subscription = callback.auth.onAuthStateChange(event => events.push(event));
  try {
    const result = await callback.auth.exchangeCodeForSession("fake-single-use-code");
    assert.equal(result.error, null);
    assert.equal(result.data.redirectType, "recovery");
    assert.ok(events.includes("PASSWORD_RECOVERY"));
    assert.equal(recoverCalls, 1);
    assert.equal(exchangeCalls, 1);
    assert.equal(shared.getItem("sb-example-auth-token-code-verifier"), null);
  } finally { subscription.data.subscription.unsubscribe(); }
});

test("Supabase recover returns structured rate-limit code, message and status", async () => {
  const client = createClient("https://example.supabase.co", "fake-public-key", {
    global: { fetch: async () => Response.json({ error_code: "over_email_send_rate_limit", msg: "Email rate limit exceeded" }, { status: 429 }) },
    auth: { flowType: "pkce", detectSessionInUrl: false, autoRefreshToken: false, storage: createWebAuthStorage(memoryStorage(), memoryStorage()) },
  });
  const { error } = await client.auth.resetPasswordForEmail("test@example.invalid", { redirectTo: "http://localhost:8083/reset-password" });
  assert.equal(error?.code, "over_email_send_rate_limit");
  assert.equal(error?.message, "Email rate limit exceeded");
  assert.equal(error?.status, 429);
  assert.match(recoveryRequestErrorMessage(error), /over_email_send_rate_limit; HTTP: 429/);
});
