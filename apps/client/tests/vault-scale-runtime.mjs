import assert from "node:assert/strict";
import { createVaultService } from "../src/features/vault/data/vaultService.ts";
import { cryptoPort } from "./vault-test-crypto.mjs";

// Use the exact production encryption envelope with disposable in-memory storage.
export async function measureVault(page, backend, origin, options) {
  const { count = 1000, passes = 3, pageSize } = options;
  assert.ok(Number.isInteger(count) && count >= 2 && count <= 1000);
  const phrase = "Synthetic capacity check only";
  const service = createVaultService(backend, cryptoPort);
  const { masterKey } = await service.initialize(phrase);
  const title = index => "Fixture " + String(index).padStart(4, "0");
  for (let i = 1; i <= count; i++) {
    const prepared = await service.prepareItem(backend.state.owner, masterKey, new Uint8Array([65]), {
      version: 1, title: title(i), fileName: null, mimeType: "text/plain",
      category: "Synthetic", tags: ["volume"], expiryDate: null, updatedAt: "2026-12-01T12:00:00Z",
    }, "note", null);
    await service.uploadPrepared(prepared);
    service.wipePreparedItem(prepared);
  }
  masterKey.fill(0);
  assert.equal(backend.state.entries.size, count);
  const samples = [];
  const button = name => page.getByRole("button", { name, exact: true });
  const text = value => page.getByText(value, { exact: true });
  page.setDefaultTimeout(60_000);
  for (let run = 0; run < passes; run++) {
    await page.goto(origin + "/vault");
    await page.getByLabel("Vault passphrase", { exact: true }).fill(phrase);
    const start = performance.now();
    await button("Unlock Vault").click();
    await text(title(1)).waitFor();
    const unlockMs = Math.round(performance.now() - start);
    const nodes = await page.evaluate(() => document.querySelectorAll("*").length);
    const rendered = await button("Export").count();
    const search = page.getByLabel("Search encrypted Vault metadata", { exact: true });
    const searchStart = performance.now();
    await search.fill(title(count));
    await text(title(1)).waitFor({ state: "detached" });
    await text(title(count)).waitFor();
    const filterMs = Math.round(performance.now() - searchStart);
    assert.equal(await button("Export").count(), 1);
    samples.push({ unlockMs, filterMs, nodes, rendered });
    if (pageSize && count > pageSize) {
      assert.equal(rendered, pageSize);
      await search.fill("");
      await button("Next items").click();
      await text(title(pageSize + 1)).waitFor();
      assert.equal(await text(title(1)).count(), 0);
      await search.fill(title(1));
      await text(title(1)).waitFor();
      assert.equal(await button("Next items").count(), 0);
    }
    console.log("Local Vault scale", count, samples.at(-1));
  }
  return samples;
}
