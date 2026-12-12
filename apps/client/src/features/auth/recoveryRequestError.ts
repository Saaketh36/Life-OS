type RecoveryFailure = { code?: unknown; message?: unknown; status?: unknown; name?: unknown };

/** Show actionable diagnostics without echoing arbitrary server responses or account details. */
export function recoveryRequestErrorMessage(error: unknown): string {
  const failure: RecoveryFailure = error && typeof error === "object" ? error as RecoveryFailure : {};
  const code = typeof failure.code === "string" && /^[a-z][a-z0-9_]{1,64}$/.test(failure.code) ? failure.code : null;
  const status = typeof failure.status === "number" && Number.isInteger(failure.status) && failure.status >= 100 && failure.status <= 599 ? failure.status : null;
  const raw = typeof failure.message === "string" ? failure.message.toLowerCase() : "";
  const diagnostic = code || status ? ` (Supabase code: ${code ?? "unavailable"}; HTTP: ${status ?? "unavailable"}).` : "";

  let message: string;
  if (code === "over_email_send_rate_limit" || code === "over_request_rate_limit" || status === 429) {
    message = "Recovery email requests are rate limited. Wait before trying again; further requests may extend the delay.";
  } else if (code === "email_address_not_authorized") {
    message = "Supabase's default mail service only sends to project team addresses. Check the recipient in your project settings.";
  } else if (code === "email_address_invalid") {
    message = "This email address is not accepted by Supabase. Check the address and try again later.";
  } else if (code === "email_provider_disabled") {
    message = "Email authentication is disabled for this project. Check Supabase Auth settings.";
  } else if (raw.includes("redirect") && (status === 400 || status === 422)) {
    message = "The recovery redirect was rejected. Check the allowed URL for this app in Supabase Auth settings.";
  } else if (/storage|localstorage|sessionstorage|quota exceeded|access is denied|securityerror|securestore/.test(raw) || failure.name === "SecurityError") {
    message = "Browser recovery storage is unavailable. Allow storage for this site, then try again.";
  } else if (error instanceof TypeError || /network request failed|failed to fetch|networkerror|fetch failed/.test(raw)) {
    message = "LifeOS could not reach Supabase. Check your connection before trying again.";
  } else if (status !== null && status >= 500) {
    message = "Supabase could not send the recovery email right now. Try again later.";
  } else {
    message = "Recovery email could not be sent. Check the diagnostic code before trying again.";
  }
  return message + diagnostic;
}
