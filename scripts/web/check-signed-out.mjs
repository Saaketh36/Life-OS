import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { verifyExport } from "./verify-export.mjs";

// Check the configured bundle without a session, a local server or live API access.
const root = resolve(process.argv[2] ?? "");
if (!process.argv[2]) throw Error("Supply a configured web export directory.");
await verifyExport(root);
const tools = createRequire(resolve(process.env.LIFEOS_BROWSER_TOOLS ?? ".", "package.json"));
const { chromium } = tools("playwright-core");
const files = new Set((await readdir(root, { recursive: true })).map(p => p.replaceAll("\\", "/")));
const routes = [...files].filter(p => /^(?:home|finance(?:-[a-z-]+)?|vault|add|automation|quick-add|statement-import)\.html$/.test(p))
  .map(p => "/" + p.slice(0, -5));
routes.push("/", "/home/", "/vault?source=bookmark", "/transaction/10000000-0000-4000-8000-000000000001");
const origin = "https://lifeos.example.test";
const browser = await chromium.launch({ channel: process.env.LIFEOS_BROWSER_CHANNEL || "msedge" });
try {
  const context = await browser.newContext({ serviceWorkers: "block", viewport: { width: 360, height: 800 } });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  let external = 0, errors = 0;
  page.on("pageerror", () => errors++);
  await context.route("**/*", route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== origin || req.method() !== "GET") {
      external++;
      return route.abort();
    }
    const path = url.pathname.slice(1);
    const name = files.has(path + ".html") ? path + ".html" : path;
    if (files.has(name) && /\.(html|js|png)$/.test(name)) return route.fulfill({ path: join(root, name) });
    if (req.isNavigationRequest()) return route.fulfill({ path: join(root, "index.html") });
    return route.abort();
  });
  async function checkTargets(controls, width) {
    for (const control of controls) {
      await control.waitFor();
      const box = await control.boundingBox();
      assert.ok(box && box.height >= 48 && box.width >= 48 && box.x >= 0 && box.x + box.width <= width,
        control.toString() + " target at " + width + "px " + JSON.stringify(box));
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
  }
  for (const width of [320, 360, 412, 1280]) {
    await page.setViewportSize({ width, height: 720 });
    await page.goto(origin + "/login");
    const forgot = page.getByRole("link", { name: "Forgot password?" });
    await checkTargets([page.getByLabel("Email", { exact: true }), page.getByLabel("Password", { exact: true }),
      page.getByRole("button", { name: "Sign in", exact: true }), forgot], width);
    await forgot.click();
    const back = page.getByRole("link", { name: /Back to sign in/ });
    await checkTargets([back, page.getByLabel("Account email"),
      page.getByRole("button", { name: "Send recovery link" })], width);
    await back.click();
    await forgot.waitFor();
    assert.equal(errors, 0);
    assert.equal(external, 0);
  }
  console.log("Account recovery round trip and 48px targets passed at four widths.");
  await page.setViewportSize({ width: 360, height: 800 });
  for (const path of routes.sort()) {

    await page.goto(origin + path);
    await page.getByRole("button", { name: "Sign in", exact: true }).waitFor().catch(() => {
      throw Error("Sign-in missing at " + path);
    });
    assert.equal(errors, 0, "Page exception at " + path);
    assert.equal(external, 0, "Unexpected outbound request at " + path);
  }
  console.log(routes.length + " signed-out routes showed sign-in without live requests.");
} finally {
  await browser.close();
}
