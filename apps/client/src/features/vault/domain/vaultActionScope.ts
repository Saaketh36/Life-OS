export type VaultActionScope = {
  active(): boolean;
  assertActive(): void;
  accept<T>(value: T, discard?: (value: T) => void): T;
};

/** Own asynchronous results only for the lifetime of the action that requested them. */
export function createVaultActionScope(active: () => boolean): VaultActionScope {
  function assertActive() {
    if (!active()) throw new Error("VAULT_ACTION_ENDED");
  }
  return {
    active,
    assertActive,
    accept(value, discard) {
      if (!active()) {
        discard?.(value);
        assertActive();
      }
      return value;
    },
  };
}
