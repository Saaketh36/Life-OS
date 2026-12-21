import { createRequire } from "node:module";
import { resolve } from "node:path";
import { verifyExport } from "./verify-export.mjs";
import { verifyRoutes } from "./verify-routes.mjs";
import { verifyRecovery } from "../../apps/client/tests/recovery-runtime.mjs";

const [, , exportDir, option] = process.argv;
if (!exportDir || (option && !["--scale", "--reader"].includes(option))) {
  throw new Error("Usage: node scripts/web/check-client.mjs WEB_ONLY_SYNTHETIC_EXPORT [--scale|--reader]");
}
const root = resolve(exportDir);
// Verify the artifact before launching anything. No real account or user profile.
const report = await verifyExport(root, { synthetic: true });
console.log("Verified synthetic web export", report);
const tools = createRequire(resolve(process.env.LIFEOS_BROWSER_TOOLS ?? ".", "package.json"));
const { chromium } = tools("playwright-core");
const browser = await chromium.launch({ channel: process.env.LIFEOS_BROWSER_CHANNEL || "msedge" });
const timeout = setTimeout(() => {
  console.error("Browser check timed out.");
  process.exitCode = 1;
  void browser.close();
}, 300_000);
try {
  await verifyRoutes(browser, root);
  const reader = option === "--reader" ? await (await import("./reader-checks.mjs")).readerChecks() : null;
  await verifyRecovery(browser, root, { checkReader: reader?.check });
  reader?.finish();
  if (option === "--scale") {
    const samples = await verifyRecovery(browser, root, {
      vaultScale: { count: 1000, pageSize: 20, passes: 3 },
    });
    const median = key => samples.map(sample => sample[key]).sort((a, b) => a - b)[1];
    console.log("Vault scale medians", { unlockMs: median("unlockMs"), filterMs: median("filterMs") });
  }
} finally {
  clearTimeout(timeout);
  await browser.close();
}
