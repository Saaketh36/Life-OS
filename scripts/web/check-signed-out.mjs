import { createServer } from "node:http";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { verifyExport } from "./verify-export.mjs";

// Check the configured bundle without a session or live API access.
const root = resolve(process.argv[2] ?? "");
if (!process.argv[2]) throw Error("Supply a configured web export directory.");
await verifyExport(root);
const live = process.argv[3] === "--production";
const tunnel = live ? undefined : process.argv[3];
if (tunnel !== undefined) {
  assert.ok(/^[1-9]\d{0,4}$/.test(tunnel) && Number(tunnel) <= 65535, "Invalid loopback port");
}
const tools = createRequire(resolve(process.env.LIFEOS_BROWSER_TOOLS ?? ".", "package.json"));
const { chromium } = tools("playwright-core");
const files = new Set((await readdir(root, { recursive: true })).map(p => p.replaceAll("\\", "/")));
const routes = [...files].filter(p => /^(?:home|finance(?:-[a-z-]+)?|vault|add|automation|quick-add|statement-import)\.html$/.test(p))
  .map(p => "/" + p.slice(0, -5));
const aliases = new Map();
{
  const rules = await readFile(join(root, "_redirects"), "utf8");
  for (const line of rules.trim().split(/\r?\n/)) {
    const [from, to] = line.split(" ");
    aliases.set(from, to);
  }
  for (const path of [...routes]) routes.push(path + "/", path + "/index.html");
}
routes.push("/", "/vault?source=bookmark", "/transaction/10000000-0000-4000-8000-000000000001");

const browser = await chromium.launch({ channel: process.env.LIFEOS_BROWSER_CHANNEL || "msedge" });
const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (aliases.has(url.pathname)) {
    res.writeHead(302, { Location: aliases.get(url.pathname) + url.search });
    return res.end();
  }
  const path = url.pathname.slice(1);
  const name = files.has(path + ".html") ? path + ".html" : path;
  const file = files.has(name) && /\.(html|js|png)$/.test(name) ? name : "index.html";
  res.setHeader("Content-Type", file.endsWith(".js") ? "text/javascript" :
    file.endsWith(".png") ? "image/png" : "text/html; charset=utf-8");
  res.end(await readFile(join(root, file)));
});
try {
  if (!live && !tunnel) await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const origin = live ? "https://lifeos36.vercel.app" : "http://127.0.0.1:" + (tunnel ?? server.address().port);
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
    return route.continue();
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
  console.log(routes.length + " signed-out routes showed sign-in without external API requests.");
} finally {
  if (server.listening) server.close();
  await browser.close();
}
