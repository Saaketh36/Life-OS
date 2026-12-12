type AuthErrorLike = { message?: unknown; status?: unknown; code?: unknown };

/** Return a safe, actionable sign-in message without exposing backend details. */
export function authErrorMessage(error: unknown): string {
  const candidate = error && typeof error === "object" ? error as AuthErrorLike : {};
  const message = typeof candidate.message === "string" ? candidate.message.toLowerCase() : "";
  const code = typeof candidate.code === "string" ? candidate.code.toLowerCase() : "";
  const status = typeof candidate.status === "number" ? candidate.status : undefined;

  if (code === "email_not_confirmed" || message.includes("email not confirmed")) {
    return "Confirm your email address before signing in.";
  }
  if (message.includes("invalid login credentials") || code === "invalid_credentials" || status === 400) {
    return "Email or password was not recognized. Check both and try again.";
  }
  if (status === 429 || message.includes("rate limit")) {
    return "Too many sign-in attempts. Wait a few minutes, then try again.";
  }
  if (status !== undefined && status >= 500) {
    return "The sign-in service is temporarily unavailable. Try again shortly.";
  }
  if (/network request failed|failed to fetch|networkerror|fetch failed/.test(message) || error instanceof TypeError) {
    return "LifeOS could not reach Supabase. Check your internet connection and try again.";
  }
  if (/timed out|timeout|aborted|aborterror/.test(message)) {
    return "The sign-in request timed out. Check your connection and try again.";
  }
  if (/secure.?store|keychain|keystore|storage/.test(message)) {
    return "LifeOS could not access secure session storage. Restart the app and try again.";
  }
  return "Sign-in failed. Check your email and password, then try again.";
}
