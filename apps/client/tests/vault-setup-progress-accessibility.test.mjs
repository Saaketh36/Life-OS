import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const vaultScreen = await readFile(new URL("../app/(main)/vault.tsx", import.meta.url), "utf8");

test("Vault setup progress uses an Android-supported live region", () => {
  const progressStatus = vaultScreen.match(/\{message\s*\?\s*<AppText([^>]*)>\{message\}<\/AppText>\s*:\s*null\}/);
  assert.ok(progressStatus, "Vault status message should render through AppText");
  assert.match(progressStatus[1], /accessibilityLiveRegion="polite"/);
  assert.doesNotMatch(progressStatus[1], /accessibilityRole=/);
  assert.doesNotMatch(vaultScreen, /accessibilityRole="status"/);
});
