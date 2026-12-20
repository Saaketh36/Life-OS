import test from "node:test";
import assert from "node:assert/strict";
import { parsePreferences, reminderUpdate } from "../src/features/dashboard/preferences.ts";

const settings = { revision: 7, notifications_enabled: true, balance_hidden: true, generic_push_preview: false };

test("reminder updates preserve existing privacy choices and revision guard", () => {
  assert.deepEqual(reminderUpdate(parsePreferences(settings)), {
    p_expected_revision: 7, p_notifications_enabled: false,
    p_balance_hidden: true, p_generic_push_preview: false,
  });
});

test("malformed preferences cannot silently enable notifications or expose balances", () => {
  for (const invalid of [null, {}, { revision: 0 }, { notifications_enabled: "false" },
    { balance_hidden: null }, { generic_push_preview: undefined }]) {
    assert.throws(() => parsePreferences(invalid === null || !Object.keys(invalid).length
      ? invalid : { ...settings, ...invalid }));
  }
});
