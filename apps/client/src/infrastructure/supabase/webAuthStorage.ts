/** Keep session tokens scoped to a tab while allowing emailed PKCE callbacks in another tab. */
export function createWebAuthStorage(session: Storage | undefined, shared: Storage | undefined) {
  const location = (key: string) => key.startsWith("sb-") && key.endsWith("-code-verifier") ? shared : session;
  return {
    getItem: async (key: string) => location(key)?.getItem(key) ?? null,
    setItem: async (key: string, value: string) => {
      const storage = location(key);
      if (!storage) throw new Error("Browser recovery storage is unavailable.");
      storage.setItem(key, value);
    },
    removeItem: async (key: string) => { location(key)?.removeItem(key); },
  };
}
