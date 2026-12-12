type RefreshLifecycle = {
  startAutoRefresh: () => Promise<void>;
  stopAutoRefresh: () => Promise<void>;
};

type Diagnostic = (entry: { operation: "start" | "stop"; appState: "active" | "background" }) => void;

/** Keep platform lifecycle rejections from escaping as unhandled JS promises. */
export async function syncAuthRefreshLifecycle(
  auth: RefreshLifecycle,
  active: boolean,
  diagnostic: Diagnostic = (entry) => console.warn("[LifeOS] auth_refresh_lifecycle_failed", entry),
): Promise<void> {
  try {
    if (active) await auth.startAutoRefresh();
    else await auth.stopAutoRefresh();
  } catch {
    try {
      diagnostic({ operation: active ? "start" : "stop", appState: active ? "active" : "background" });
    } catch {
      // Diagnostics must never make a recoverable lifecycle failure fatal.
    }
  }
}
