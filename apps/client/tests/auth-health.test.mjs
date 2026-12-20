import assert from "node:assert/strict";
import test from "node:test";
import { checkAuthHealth } from "../src/features/auth/authHealth.ts";
import { isConnectionFailure } from "../src/features/auth/authErrorMessage.ts";
const config = { supabaseUrl: "https://lifeos.example.test/", supabaseAnonKey: "synthetic-public" };

test("health check uses only the public key and never submits a login", async () => {
  let sent;
  const result = await checkAuthHealth(config, async (url, opts) => {
    sent = { url, opts };
    return Response.json({ name: "GoTrue" });
  });
  assert.equal(result, "available");
  assert.equal(sent.url, "https://lifeos.example.test/auth/v1/health");
  assert.equal(sent.opts.method, "GET");
  assert.deepEqual(sent.opts.headers, { apikey: config.supabaseAnonKey, Accept: "application/json" });
  assert.equal(sent.opts.credentials, "omit");
  assert.equal(sent.opts.redirect, "error");
  assert.equal(sent.opts.body, undefined);
});
test("health check distinguishes invalid configuration, captive portals and service failures", async () => {
  for (const url of [
    "file:///file",
    "http://untrusted.example",
    "https://user:pass@example.test",
    "https://example.test/?session=x",
  ]) {
    let calls = 0;
    assert.equal(
      await checkAuthHealth({ ...config, supabaseUrl: url }, async () => {
        calls++;
      }),
      "configuration",
    );
    assert.equal(calls, 0);
  }
  for (const [status, result] of [
    [401, "configuration"],
    [403, "configuration"],
    [429, "busy"],
    [503, "unavailable"],
    [200, "unavailable"],
  ]) {
    assert.equal(await checkAuthHealth(config, async () => new Response("<html>", { status })), result);
  }
  assert.equal(
    await checkAuthHealth(config, async () => {
      throw Error("private diagnostic");
    }),
    "unreachable",
  );
});
test("hung checks are aborted even if the transport ignores cancellation", async () => {
  let signal;
  assert.equal(
    await checkAuthHealth(
      config,
      (_, o) => {
        signal = o.signal;
        return new Promise(() => {});
      },
      8,
    ),
    "unreachable",
  );
  assert.equal(signal.aborted, true);
});
test("offer connection diagnostics only for network and service errors", () => {
  for (const e of [
    { status: 400 },
    { status: 429 },
    new TypeError("SecureStore unavailable"),
    new TypeError("invalid input"),
  ])
    assert.equal(isConnectionFailure(e), false);
  for (const e of [
    { status: 502 },
    new TypeError("Network request failed"),
    new Error("Authentication request timed out."),
  ])
    assert.equal(isConnectionFailure(e), true);
});
