import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { verifyExport } from "./verify-export.mjs";

// Serve only a synthetic export. Abort all unrecognized requests before network access.
export async function verifyRoutes(browser, root) {
  await verifyExport(root, { synthetic: true });
  const origin = "https://lifeos.example.test";
  const context = await browser.newContext({
    viewport: { width: 360, height: 800 },
  });
  try {
    // Playwright's global blocker reads navigator.serviceWorker inside
    // the opaque PDF parser frame. Restrict the stub to the app origin.
    await context.addInitScript(appOrigin => {
      if (self.origin !== appOrigin || !("serviceWorker" in navigator)) return;
      Object.defineProperty(navigator.serviceWorker, "register", {
        value: () => Promise.reject(new Error("Service workers disabled in isolated tests")),
      });
    }, origin);
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    const transaction = "80000000-0000-4000-8000-000000000008";
    const requestedIds = [];
    const errors = [],
      requests = [],
      exchanges = [];
    page.on("pageerror", error => errors.push([new URL(page.url()).pathname, error.name, error.message.slice(0,120)]));
    await context.route("**/*", async (route) => {
      const request = route.request(),
        url = new URL(request.url());
      if (url.origin === origin) {
        const name = url.pathname.slice(1);
        const resource = name.includes(".") ? name : name + ".html";
        const file = join(root, resource);
        if (existsSync(file)) return route.fulfill({ path: file });
        if (request.isNavigationRequest()) return route.fulfill({ path: join(root, "index.html") });
        return route.abort();
      }
      if (url.origin !== "https://lifeos-test.supabase.co") return route.abort();
      if (url.pathname === "/rest/v1/finance_transactions" && request.method() === "GET") {
        requestedIds.push(url.searchParams.get("id"));
        return route.fulfill({json:{id:transaction,kind:"expense",status:"posted",amount_minor:"100",
          account_id:"70000000-0000-4000-8000-000000000007",category_id:"60000000-0000-4000-8000-000000000006",
          destination_account_id:null,occurred_at:"2026-01-02T10:12:13Z",revision:1,note:"Synthetic deep link"}});
      }
      if (url.pathname.startsWith("/rest/v1/") && request.method()==="GET")return route.fulfill({json:[]});
      if (url.pathname === "/auth/v1/recover" && request.method() === "POST") {
        requests.push({ redirect: url.searchParams.get("redirect_to"), ...request.postDataJSON() });
        return route.fulfill({ json: {} });
      }
      if (url.pathname === "/auth/v1/token" && url.searchParams.get("grant_type") === "pkce") {
        exchanges.push(request.postDataJSON());
        const user = {
          id: "10000000-0000-4000-8000-000000000001",
          email: "synthetic@example.test",
          role: "authenticated",
          app_metadata: {},
          user_metadata: {},
        };
        const token = [
          "header",
          JSON.stringify({ sub: user.id, role: user.role, exp: Math.floor(Date.now() / 1000) + 3600 }),
          "signature",
        ]
          .map((s) => Buffer.from(s).toString("base64url"))
          .join(".");
        return route.fulfill({
          json: {
            user,
            access_token: token,
            refresh_token: "synthetic",
            token_type: "bearer",
            expires_in: 3600,
          },
        });
      }
      return route.abort();
    });
    for (const path of [
      "/home",
      "/vault",
      "/finance-history",
      "/transaction/10000000-0000-4000-8000-000000000001",
    ]) {
      await page.goto(origin + path);
      await page.getByRole("button", { name: "Sign in", exact: true }).waitFor();
    }
    console.log("Protected static routes and a dynamic transaction link required sign-in");
    await page.goto(origin + "/reset-password?error_code=otp_expired");
    await page.getByText(/has expired or was already used/).waitFor();
    await page.goto(origin + "/recover");
    await page.getByLabel("Account email").fill("synthetic@example.test");
    await page.getByRole("button", { name: "Send recovery link" }).click();
    await page.getByText(/If the address is eligible/).waitFor();
    assert.equal(requests.length, 1);
    assert.equal(requests[0].redirect, origin + "/reset-password");
    await page.goto(origin + "/reset-password?code=synthetic-only&return=home");
    await page.getByText("Choose a new password.", { exact: true }).waitFor();
    for (const target of [
      page.getByRole("link", { name: /Sign in/ }),
      page.getByLabel("New password", { exact: true }),
      page.getByLabel("Confirm password", { exact: true }),
      page.getByRole("button", { name: "Save password" }),
    ]) {
      const box = await target.boundingBox();
      assert.ok(box && box.height >= 48 && box.width >= 48, "Password reset target " + target);
    }
    assert.equal(exchanges.length, 1);
    assert.equal(exchanges[0].auth_code, "synthetic-only");
    assert.equal(
      createHash("sha256").update(exchanges[0].code_verifier).digest("base64url"),
      requests[0].code_challenge,
    );
    assert.equal(new URL(page.url()).search, "?return=home");
    assert.equal(requestedIds.length,0);
    await page.goto(origin+"/transaction/"+transaction);
    await page.getByText("Synthetic deep link",{exact:true}).first().waitFor();
    await page.reload();
    await page.getByText("Synthetic deep link",{exact:true}).first().waitFor();
    assert.equal(new URL(page.url()).pathname,"/transaction/"+transaction);
    assert.ok(requestedIds.length>=2 && requestedIds.every(id=>id==="eq."+transaction));
    console.log("Authenticated dynamic URL retained its transaction ID on direct entry and reload");
    async function returnFromDirectLink(label, destination) {
      const control = page.getByRole("button", { name: label, exact: true });
      await control.waitFor();
      const box = await control.boundingBox();
      assert.ok(box && box.height >= 48 && box.width >= 48, "Return target at " + new URL(page.url()).pathname);
      await control.focus();
      await page.keyboard.press("Enter");
      await page.waitForURL(origin + destination, { timeout: 4000 });
    }
    async function checkHeading(name) {
      const heading = page.getByRole("heading", { name, exact: true });
      await heading.waitFor();
      const fits = await heading.evaluate(node => {
        const rect = node.getBoundingClientRect();
        const style = getComputedStyle(node);
        return rect.left >= 0 && rect.right <= innerWidth &&
          node.scrollWidth <= node.clientWidth + 1 &&
          parseFloat(style.lineHeight) >= parseFloat(style.fontSize);
      });
      assert.ok(fits, "Heading needs more room on " + name);
    }
    await checkHeading("Transaction details");
    await returnFromDirectLink("Back to history", "/finance-history");
    await page.setViewportSize({ width: 320, height: 700 });
    for (const [route, heading] of Object.entries({
      "finance-accounts": "Accounts", "finance-categories": "Categories",
      "finance-classification": "Expense classification", "finance-forecast": "Seven-day cash flow trend",
      "finance-history": "Transaction history", "finance-goals": "Savings goals",
      "finance-recurring": "Recurring transactions", "finance-analytics": "Finance insights",
      "finance-reports": "Financial reports", "statement-import": "Import statement",
    })) {
      await page.goto(origin + "/" + route);
      await checkHeading(heading);
      if (route === "finance-categories") {
        for (const name of ["expense", "income"]) {
          const box = await page.getByRole("button", { name, exact: true }).boundingBox();
          assert.ok(box && box.width >= 48 && box.height >= 48 && box.x >= 0 && box.x + box.width <= 320);
        }
      }
      await returnFromDirectLink("Back to Finance", "/finance");
    }
    await checkHeading("Finance");
    const nav = ["Home", "Finance", "Vault"].map(name => page.getByRole("tab", { name: new RegExp(name) }));
    nav.push(page.getByRole("button", { name: "Quick add transaction", exact: true }));
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 700 });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      let edge = 0;
      for (const item of nav) {
        const box = await item.boundingBox({ timeout: 5000 });
        assert.ok(box && box.x >= edge - 1 && box.width >= 48 && box.x + box.width <= width + 1,
          "Expected Home, Finance, Vault, Quick Add at " + width);
        edge = box.x + box.width;
      }
    }
    await page.setViewportSize({ width: 320, height: 700 });
    console.log("Home, Finance, Vault, Quick Add verified at three widths");
    for (const [label, route] of [["Accounts", "/finance-accounts"], ["Transaction history", "/finance-history"]]) {
      const shortcut = page.getByText(label, { exact: true });
      await shortcut.click({ timeout: 8000 });
      await page.waitForURL(origin + route, { timeout: 8000 });
      await checkHeading(label);
      await returnFromDirectLink("Back to Finance", "/finance");
      await checkHeading("Finance");
    }
    console.log("Polar Finance account and history shortcuts passed at 320px");
    await page.goto(origin + "/quick-add");
    await page.getByRole("dialog").getByRole("button", { name: "Add expense" }).waitFor();
    await checkHeading("Quick Add");
    await page.keyboard.press("Escape");
    await page.waitForURL(origin + "/home", { timeout: 4000 });
    await page.setViewportSize({ width: 568, height: 320 });
    await page.goto(origin + "/quick-add");
    await page.getByRole("dialog").waitFor();
    await returnFromDirectLink("Cancel", "/home");
    assert.deepEqual(errors, []);
    console.log("Direct-entry keyboard return passed for transaction, ten Finance pages and Quick Add");
    console.log(
      "Recovery callback used the same origin, exchanged one PKCE code and cleared it from the URL",
    );
  } finally {
    await context.close();
  }
}
