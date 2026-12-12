/** Bound sign-in and session-refresh network waits without changing other Supabase requests. */
export function createBoundedAuthFetch(baseFetch: typeof fetch, timeoutMs = 20000): typeof fetch {
  return (input, init) => {
    const rawUrl = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const url = new URL(rawUrl);
    if (!url.pathname.endsWith("/auth/v1/token") || !["password", "refresh_token"].includes(url.searchParams.get("grant_type") ?? "")) {
      return baseFetch(input, init);
    }
    const controller = new AbortController();
    const upstream = init?.signal;
    const cancel = () => controller.abort();
    if (upstream?.aborted) cancel();
    else upstream?.addEventListener("abort", cancel, { once: true });
    let timer: ReturnType<typeof setTimeout>;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error("Authentication request timed out."));
      }, timeoutMs);
    });
    return Promise.race([baseFetch(input, { ...init, signal: controller.signal }), deadline])
      .finally(() => { clearTimeout(timer); upstream?.removeEventListener("abort", cancel); });
  };
}
