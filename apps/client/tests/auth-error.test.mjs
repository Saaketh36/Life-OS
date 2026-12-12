import test from "node:test";
import assert from "node:assert/strict";
import { authErrorMessage } from "../src/features/auth/authErrorMessage.ts";

test("maps invalid credentials without exposing backend messages", () => {
  assert.equal(authErrorMessage({ message: "Invalid login credentials", status: 400 }), "Email or password was not recognized. Check both and try again.");
});
test("explains unconfirmed email and rate limiting", () => {
  assert.match(authErrorMessage({ code: "email_not_confirmed" }), /Confirm your email/);
  assert.match(authErrorMessage({ status: 429 }), /Too many sign-in attempts/);
});
test("separates network and secure-storage failures", () => {
  assert.match(authErrorMessage(new TypeError("Network request failed")), /internet connection/);
  assert.match(authErrorMessage(new Error("SecureStore unavailable")), /secure session storage/);
});
test("never returns an unknown raw server error", () => {
  assert.equal(authErrorMessage({ message: "sensitive diagnostic text" }), "Sign-in failed. Check your email and password, then try again.");
});
