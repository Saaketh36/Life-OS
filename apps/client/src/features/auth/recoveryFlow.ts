type RecoveryResponse = {
  data: { session: unknown; redirectType?: string | null };
  error: unknown;
};

type RecoveryAuth = {
  exchangeCodeForSession: (code: string, options?: { flowId: string }) => Promise<RecoveryResponse>;
};

let lastCode: string | null = null;
let lastExchange: Promise<RecoveryResponse> | null = null;

/** A recovery code is single use, including across React effect reruns or remounts. */
export function exchangeRecoveryCode(auth: RecoveryAuth, code: string, flowId?: string): Promise<RecoveryResponse> {
  if (lastCode !== code || !lastExchange) {
    lastCode = code;
    lastExchange = auth.exchangeCodeForSession(code, flowId ? { flowId } : undefined);
  }
  return lastExchange;
}

export function isRecoveryExchange(response: RecoveryResponse): boolean {
  return !response.error && !!response.data.session && response.data.redirectType === "recovery";
}

export function recoveryErrorMessage(error: unknown): string {
  const candidate = error && typeof error === "object" ? error as { code?: unknown; message?: unknown; status?: unknown } : {};
  const code = typeof candidate.code === "string" ? candidate.code.toLowerCase() : "";
  const message = typeof candidate.message === "string" ? candidate.message.toLowerCase() : "";
  if (code === "pkce_code_verifier_not_found" || message.includes("code verifier") || message.includes("code_verifier")) {
    return "The recovery verifier is missing. Request a new link in this browser or app, then open it on the same device.";
  }
  if (code === "otp_expired" || code === "invalid_grant" || code === "flow_state_not_found" || message.includes("expired") || message.includes("invalid grant") || message.includes("already used")) {
    return "This recovery link has expired or was already used. Request a new link.";
  }
  if (/network request failed|failed to fetch|networkerror|fetch failed/.test(message) || error instanceof TypeError) {
    return "Could not reach the sign-in service. Check your connection and request a new recovery link.";
  }
  if (message.includes("storage") || message.includes("securestore") || message.includes("keychain") || message.includes("keystore")) {
    return "Recovery storage is unavailable. Enable browser storage or restart the app, then request a new link.";
  }
  return "The recovery link could not be verified. Request a new link and try again.";
}

/** Remove only callback secrets; keep unrelated navigation parameters intact. */
export function removeRecoveryQuery(url: URL): string {
  for (const name of ["code", "sb_flow_id", "error", "error_code", "error_description"]) url.searchParams.delete(name);
  return url.toString();
}
