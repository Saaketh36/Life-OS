import test from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import { createWebAuthStorage } from "../src/infrastructure/supabase/webAuthStorage.ts";
import { createBoundedAuthFetch } from "../src/infrastructure/supabase/boundedAuthFetch.ts";
import { authErrorMessage } from "../src/features/auth/authErrorMessage.ts";

function memoryStorage() {
  const items = new Map();
  return { getItem: key => items.get(key) ?? null, setItem: (key, value) => items.set(key, value), removeItem: key => items.delete(key) };
}

test("login after a completed recovery settles, restores the session and signs out", async () => {
  const sessionStorage = memoryStorage();
  const verifierStorage = memoryStorage();
  const events = [];
  const user = { id: "00000000-0000-4000-8000-000000000001", aud: "authenticated", role: "authenticated", email: "test@example.invalid", app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
  const session = { access_token: "fake-access", refresh_token: "fake-refresh", token_type: "bearer", expires_in: 3600, user };
  const requests = [];
  const fetch = async (input, options) => {
    const url = new URL(String(input));
    requests.push(`${options.method} ${url.pathname} ${url.searchParams.get("grant_type") ?? ""}`);
    if (url.pathname.endsWith("/recover")) return Response.json({});
    if (url.pathname.endsWith("/token")) return Response.json(session);
    if (url.pathname.endsWith("/user")) return Response.json(user);
    if (url.pathname.endsWith("/logout")) return Response.json({});
    throw new Error("Unexpected fake endpoint");
  };
  const client = () => createClient("https://example.supabase.co", "fake-public-key", {
    global: { fetch },
    auth: { storage: createWebAuthStorage(sessionStorage, verifierStorage), autoRefreshToken: false, detectSessionInUrl: false, flowType: "pkce" },
  });
  const auth = client().auth;
  const { data: listener } = auth.onAuthStateChange(event => { events.push(event); });
  let deadline;
  try {
    assert.equal((await auth.resetPasswordForEmail("test@example.invalid")).error, null);
    assert.equal((await auth.exchangeCodeForSession("fake-code")).error, null);
    assert.equal((await auth.updateUser({ password: "fake-new-password" })).error, null);
    const result = await Promise.race([
      auth.signInWithPassword({ email: "test@example.invalid", password: "fake-new-password" }),
      new Promise((_, reject) => { deadline = setTimeout(() => reject(new Error("Sign-in hung after recovery")), 2000); }),
    ]);
    assert.equal(result.error, null);
    assert.ok(events.includes("PASSWORD_RECOVERY"));
    assert.ok(events.includes("USER_UPDATED"));
    assert.ok(events.includes("SIGNED_IN"));
    assert.equal((await client().auth.getSession()).data.session?.user.id, user.id);
    assert.equal((await auth.signOut({ scope: "local" })).error, null);
    assert.equal((await auth.getSession()).data.session, null);
    assert.deepEqual(requests.filter(item => item.includes("/token")), ["POST /auth/v1/token pkce", "POST /auth/v1/token password"]);
  } finally { clearTimeout(deadline); listener.subscription.unsubscribe(); }
});

test("a stalled password grant returns a useful error instead of hanging forever", async () => {
  const fetch = createBoundedAuthFetch(() => new Promise(() => {}), 15);
  const auth = createClient("https://example.supabase.co", "fake-public-key", {
    global: { fetch },
    auth: { storage: createWebAuthStorage(memoryStorage(), memoryStorage()), autoRefreshToken: false, detectSessionInUrl: false },
  }).auth;
  const { error } = await auth.signInWithPassword({ email: "test@example.invalid", password: "fake-password" });
  assert.match(authErrorMessage(error), /timed out/);
});

test("unrelated API fetches remain unchanged", async () => {
  const baseFetch = async () => Response.json({ ok: true });
  const fetch = createBoundedAuthFetch(baseFetch, 15);
  assert.equal((await (await fetch("https://example.supabase.co/rest/v1/profiles")).json()).ok, true);
});
