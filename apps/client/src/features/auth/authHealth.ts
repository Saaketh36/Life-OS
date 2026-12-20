import { withRequestDeadline } from "../../shared/utils/withRequestDeadline.ts";

type PublicConfig = { supabaseUrl: string; supabaseAnonKey: string };
export type AuthHealth = "available" | "configuration" | "busy" | "unreachable" | "unavailable";

export const authHealthMessages: Record<AuthHealth, string> = {
  available: "The sign-in service is responding. Try signing in again.",
  configuration: "The service did not accept this app’s configuration. Check for an updated build.",
  busy: "The service is busy. Wait a few minutes before checking again.",
  unreachable: "The sign-in service is still out of reach. Check your connection or try again later.",
  unavailable: "The sign-in service is temporarily unavailable. Try again later.",
};

// Only the configured gateway and its public app key are used. No auth session or form values.
export async function checkAuthHealth(
  config: PublicConfig | null,
  request: typeof fetch = fetch,
  timeoutMs = 8000,
): Promise<AuthHealth> {
  if (!config?.supabaseAnonKey) return "configuration";
  let url: URL;
  try {
    url = new URL(config.supabaseUrl);
    if (
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      (url.protocol !== "https:" && !(url.protocol === "http:" && url.hostname === "localhost"))
    ) {
      return "configuration";
    }
    url.pathname = url.pathname.replace(/\/$/, "") + "/auth/v1/health";
  } catch {
    return "configuration";
  }

  const controller = new AbortController();
  async function probe(): Promise<AuthHealth> {
    const response = await request(url.toString(), {
      method: "GET",
      headers: { apikey: config!.supabaseAnonKey, Accept: "application/json" },
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
      signal: controller.signal,
    });
    if (response.status === 401 || response.status === 403) return "configuration";
    if (response.status === 429) return "busy";
    if (!response.ok) return "unavailable";
    const payload = await response.json().catch(() => null);
    return payload?.name === "GoTrue" ? "available" : "unavailable";
  }
  try {
    return await withRequestDeadline(probe(), timeoutMs, "timeout", "offline");
  } catch {
    return "unreachable";
  } finally {
    controller.abort();
  }
}
