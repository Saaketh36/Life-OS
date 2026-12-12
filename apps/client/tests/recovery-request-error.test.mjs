import test from "node:test";
import assert from "node:assert/strict";
import { recoveryRequestErrorMessage } from "../src/features/auth/recoveryRequestError.ts";

test("explains Supabase recovery limits and includes nonsecret diagnostics", () => {
  const text = recoveryRequestErrorMessage({ code: "over_email_send_rate_limit", status: 429, message: "Email rate limit exceeded" });
  assert.match(text, /rate limited/);
  assert.match(text, /over_email_send_rate_limit; HTTP: 429/);
});

test("explains default mail service restrictions", () => {
  assert.match(recoveryRequestErrorMessage({ code: "email_address_not_authorized", status: 403 }), /project team addresses/);
});

test("distinguishes storage failure and invalid redirect", () => {
  assert.match(recoveryRequestErrorMessage(new DOMException("Access is denied", "SecurityError")), /Browser recovery storage is unavailable/);
  assert.match(recoveryRequestErrorMessage({ status: 400, message: "invalid redirect" }), /redirect was rejected/);
});

test("does not display arbitrary backend messages, addresses or secrets", () => {
  const text = recoveryRequestErrorMessage({ code: "invalid_code", status: 400, message: "secret@example.invalid token=private" });
  assert.match(text, /invalid_code; HTTP: 400/);
  assert.doesNotMatch(text, /secret@example.invalid|private/);
});
