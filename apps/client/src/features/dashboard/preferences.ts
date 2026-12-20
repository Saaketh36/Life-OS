export type Preferences = {
  revision: number;
  notifications_enabled: boolean;
  generic_push_preview: boolean;
  balance_hidden: boolean;
};

export function parsePreferences(value: unknown): Preferences {
  const row = value as Partial<Preferences> | null;
  if (!row || typeof row.revision !== "number" || !Number.isSafeInteger(row.revision)
    || row.revision < 1 || typeof row.notifications_enabled !== "boolean"
    || typeof row.generic_push_preview !== "boolean" || typeof row.balance_hidden !== "boolean") {
    throw new Error("Preferences unavailable. Refresh to try again.");
  }
  return {
    revision: row.revision,
    notifications_enabled: row.notifications_enabled,
    generic_push_preview: row.generic_push_preview,
    balance_hidden: row.balance_hidden,
  };
}

export function reminderUpdate(current: Preferences) {
  return {
    p_expected_revision: current.revision,
    p_notifications_enabled: !current.notifications_enabled,
    p_balance_hidden: current.balance_hidden,
    p_generic_push_preview: current.generic_push_preview,
  };
}
