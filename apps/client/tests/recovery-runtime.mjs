import fs from "node:fs";
import { simulatedVault, verifyVaultFiles } from "./vault-storage-runtime.mjs";
import assert from "node:assert/strict";
const origin = "http://localhost:4173";
// Use an isolated browser and an export built with the synthetic Supabase URL below.
export async function verifyRecovery(browser, root, { onReportLayout, vaultScale, checkReader } = {}) {
  const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
  try {
    // Playwright's global service worker blocker accesses navigator.serviceWorker
    // inside opaque statement parser frames, where the browser rejects the getter.
    // Those frames cannot register workers. Block registration on the test origin.
    await context.addInitScript(testOrigin => {
      if (self.origin !== testOrigin || !("serviceWorker" in navigator)) return;
      Object.defineProperty(navigator.serviceWorker, "register", {
        value: () => Promise.reject(new Error("Service workers disabled in isolated tests")),
      });
    }, origin);
    const page = await context.newPage();
    page.setDefaultTimeout(9000);
    const batch = "20000000-0000-4000-8000-000000000002";
    const operation = "30000000-0000-4000-8000-000000000003";
    const rollbacks = [],
      confirmations = [];
    const account = "40000000-0000-4000-8000-000000000004";
    let attempts = 0,
      health = 0,
      failRead = false,
      creates = 0,
      usageReads = 0;

    const user = {
      id: "10000000-0000-4000-8000-000000000001",
      email: "owner@example.test",
      aud: "authenticated",
      role: "authenticated",
      user_metadata: {},
      app_metadata: {},
    };
    const otherUser = { ...user, id: "20000000-0000-4000-8000-000000000002", email: "second@example.test" };
    const tokenExpiry = Math.floor(Date.now() / 1000) + 3600;
    const tokenFor = (identity) => [
      "header",
      JSON.stringify({ sub: identity.id, role: identity.role, exp: tokenExpiry }),
      "signature",
    ]
      .map((s) => Buffer.from(s).toString("base64url"))
      .join(".");
    const errors = [];
    let checkingClassification = false;
    let forecastMode;
    const preferenceWrites = [];
    const preferences = {
      revision: 1, notifications_enabled: true, balance_hidden: false, generic_push_preview: true,
    };
    const forecastFields = [];
    const classificationWrites = [];
    const logouts = [];
    const periods = [], reportReads = [];
    const vault = simulatedVault(user.id, origin);
    page.on("pageerror", (e) => errors.push(e.message));
    await context.route("**/*", async (r) => {
      const req = r.request(),
        url = new URL(req.url());
      if (checkingClassification && url.pathname !== "/rest/v1/rpc/get_finance_summary" &&
          url.pathname.startsWith("/rest/v1/") &&
          !["GET", "HEAD", "OPTIONS"].includes(req.method())) {
        classificationWrites.push(url.pathname);
      }
      if (url.origin === origin) {
        const file = root + url.pathname + (!url.pathname.includes(".") ? ".html" : "");
        return fs.existsSync(file) && fs.statSync(file).isFile() ? r.fulfill({ path: file }) : r.abort();
      }
      if (url.origin !== "https://lifeos-test.supabase.co") return r.abort();
      const reply = (payload, status = 200) =>
        r.fulfill({
          status,
          contentType: "application/json",
          body: JSON.stringify(payload),
          headers: { "access-control-allow-origin": origin },
        });
      if (url.pathname.startsWith("/storage/v1/") ||
          /^\/rest\/v1\/rpc\/(?:list_vault_|reserve_vault_|complete_vault_|begin_delete_vault_|finish_delete_vault_)/.test(url.pathname)) {
        return vault.handle(r, url, reply);
      }
      switch (url.pathname) {
        case "/auth/v1/logout":
          logouts.push([req.method(), url.searchParams.get("scope")]);
          return reply({});
        case "/auth/v1/token": {
          if (++attempts === 1) return r.abort();
          const identity = req.postDataJSON().email === otherUser.email ? otherUser : user;
          return reply({
            user: identity,
            access_token: tokenFor(identity),
            expires_in: 3600,
            refresh_token: "synthetic",
            token_type: "bearer",
          });
        }
        case "/auth/v1/health":
          health++;
          assert.equal(req.method(), "GET");
          assert.equal(req.postData(), null);
          assert.equal(req.headers().authorization, undefined);
          return reply({ name: "GoTrue" });
        case "/auth/v1/user":
          return reply(req.headers().authorization === "Bearer " + tokenFor(otherUser) ? otherUser : user);
        case "/rest/v1/profiles":
          return reply({ reporting_timezone: "Asia/Kolkata" });
        case "/rest/v1/user_preferences":
          return reply(preferences);
        case "/rest/v1/rpc/update_preferences": {
          const body = req.postDataJSON();
          preferenceWrites.push(body);
          if (body.p_expected_revision !== preferences.revision) return reply({}, 409);
          preferences.revision++;
          preferences.notifications_enabled = body.p_notifications_enabled;
          // The write committed but the caller never received the first response.
          if (preferenceWrites.length === 1) return r.abort();
          return reply(preferences);
        }
        case "/rest/v1/rpc/get_finance_summary":
          if (forecastMode === "failure") return reply({}, 400);
          return reply({ balance_minor: forecastMode === "large" ? "98000000000000" : "2800", income_minor: "2800", expense_minor: "0",
            net_savings_minor: "2800", timezone: "Asia/Kolkata", as_of: new Date().toISOString() });
        case "/rest/v1/rpc/get_dashboard_summary": {
          periods.push(req.postDataJSON());
          const now = new Date().toISOString();
          return reply({
            profile: {
              display_name: "Test",
              reporting_timezone: "Asia/Kolkata",
              privacy_mode: false,
              revision: 1,
            },
            summary: {
              balance_minor: "30000",
              income_minor: "50000",
              expense_minor: "20000",
              net_savings_minor: "30000",
              timezone: "Asia/Kolkata",
              as_of: now,
            },
            budgets: ["Synthetic food", "Synthetic travel"].map((name, i) => ({
              budget_id: "budget-" + i,
              category_id: "category-" + i,
              category_name: name,
              spent_minor: "9000",
              limit_minor: "10000",
              revision: 1,
            })),
            recent_transactions: [],
            as_of: now,
          });
        }
        case "/rest/v1/rpc/reconcile_vault_uploads":
          return reply([]);
        case "/rest/v1/rpc/update_vault_envelope":
          return vault.handle(r, url, reply);
        case "/rest/v1/rpc/get_vault_envelope":
          return reply(vault.state.envelope);
        case "/rest/v1/rpc/get_vault_usage":
          usageReads++;
          return failRead ? r.abort("namenotresolved") : vault.handle(r, url, reply);
        case "/rest/v1/rpc/initialize_vault":
          creates++;
          if (vault.state.envelope) return reply({}, 400);
          return vault.handle(r, url, reply);
        case "/rest/v1/rpc/get_finance_analytics": {
          const { p_start: start, p_end: end } = req.postDataJSON();
          return reply({
            start, end, timezone: "Asia/Kolkata",
            summary: { balance_minor: "45678", income_minor: "45678", expense_minor: "0",
              net_savings_minor: "45678", timezone: "Asia/Kolkata", as_of: new Date().toISOString() },
            months: [{ month: start, income_minor: "45678", expense_minor: "0", savings_minor: "45678" }],
            categories: [], budgets: [],
          });
        }
        case "/rest/v1/finance_transactions": {
          if (forecastMode) {
            forecastFields.push(url.searchParams.get("select"));
            const start = url.searchParams.getAll("occurred_at").find(v => v.startsWith("gte."));
            const end = url.searchParams.getAll("occurred_at").find(v => v.startsWith("lt."));
            const requested = (Date.parse(end.slice(3)) - Date.parse(start.slice(4))) / 86400000;
            assert.ok(requested === 28 || requested === 56);
            if (forecastMode === "cap" && requested === 56) {
              return r.fulfill({ json: [], headers: {
                "access-control-allow-origin": origin, "access-control-expose-headers": "content-range",
                "content-range": "*/2001",
              } });
            }
            const length = forecastMode === "extended" ? 56 : 28;
            const first = Date.parse(end.slice(3)) - length * 86400000;
            const rows = Array.from({ length }, (_, day) => ({
              id: "day-" + day, kind: "income", status: "posted", amount_minor: "100",
              occurred_at: new Date(first + (day + 0.5) * 86400000).toISOString(),
            }));
            if (forecastMode === "sparse") rows.splice(6);
            if (forecastMode === "duplicate") rows[27].id = rows[0].id;
            return r.fulfill({ json: rows, headers: {
              "access-control-allow-origin": origin, "access-control-expose-headers": "content-range",
              "content-range": forecastMode === "partial" ? "0-27/29" : `0-${rows.length-1}/${rows.length}`,
            } });
          }
          if (url.searchParams.get("limit") === "500") {
            reportReads.push(url.searchParams);
            const base = { account_id: account, destination_account_id: null,
              category_id: "50000000-0000-4000-8000-000000000005", kind: "income", revision: 1 };
            return r.fulfill({
              json: [
                { ...base, id: operation, status: "posted", note: '=1+2, "test"\nsecond line',
                  amount_minor: "45678", occurred_at: "2026-01-04T05:00:00Z" },
                { ...base, id: batch, status: "void", note: "Café", amount_minor: "7",
                  occurred_at: "2026-01-01T05:00:00Z" },
              ],
              headers: { "access-control-allow-origin": origin, "access-control-expose-headers": "content-range",
                "content-range": "0-1/2" },
            });
          }
          const isVoid = url.searchParams.get("status") === "eq.void";
          const rows = isVoid
            ? []
            : [
                {
                  id: operation,
                  account_id: account,
                  destination_account_id: null,
                  category_id: batch,
                  kind: "expense",
                  status: "posted",
                  note: "Lengthy synthetic purchase ".repeat(7),
                  amount_minor: "100",
                  revision: 1,
                  occurred_at: "2026-01-04T05:00:00Z",
                },
              ];
          return r.fulfill({
            json: rows,
            headers: {
              "access-control-allow-origin": origin,
              "access-control-expose-headers": "content-range",
              "content-range": isVoid ? "*/0" : "0-0/1",
            },
          });
        }
        case "/rest/v1/finance_accounts":
          return reply([
            {
              id: account,
              name: "Synthetic Bank",
              kind: "bank",
              currency: "INR",
              archived_at: null,
              revision: 1,
              opened_on: "2025-01-01",
            },
          ]);
        case "/rest/v1/rpc/get_finance_import_context":
          return reply({
            snapshot: {
              ledger_generation: "1",
              reporting_timezone: "Asia/Kolkata",
              profile_revision: "1",
              accounts: [{ account_id: account, revision: "1" }],
            },
            sources: req.postDataJSON().p_sources.map((source) => ({
              ...source,
              existing_batch_id: null,
              opening_balance_minor: "0",
              opened_on: "2025-01-01",
              ledger_opening_minor: "0",
              ledger_closing_minor: "0",
              legs: [],
            })),
          });
        case "/rest/v1/rpc/confirm_finance_import":
          confirmations.push(req.postDataJSON());
          if (confirmations.length === 1) return reply({ message: "missing reply" }, 503);
          return reply({
            batch_id: confirmations[0].p_operation_id,
            state: "committed",
            created_count: 1,
            linked_count: 0,
            excluded_count: 0,
            replayed: true,
          });
        case "/rest/v1/finance_categories":
          return reply([
            ...(checkingClassification ? [{
              id: "50000000-0000-4000-8000-000000000006",
              name: "Synthetic Travel", kind: "expense", revision: 1, archived_at: null,
            }, {
              id: "50000000-0000-4000-8000-000000000007",
              name: "Synthetic Meals", kind: "expense", revision: 1, archived_at: null,
            }] : []),
            {
              id: "50000000-0000-4000-8000-000000000005",
              name: "Synthetic Salary",
              kind: "income",
              revision: 1,
              archived_at: null,
            },
          ]);
        case "/rest/v1/rpc/list_finance_import_batches":
          return reply([]);
        case "/rest/v1/rpc/get_finance_import_batch":
          return reply({
            batch_id: batch,
            state: "committed",
            rows: [],
            created_count: 1,
            linked_count: 0,
            excluded_count: 0,
          });
        case "/rest/v1/rpc/rollback_finance_import":
          rollbacks.push(req.postDataJSON());
          if (rollbacks.length === 1) return reply({ message: "missing reply" }, 503);
          return reply({
            batch_id: batch,
            state: "rolled_back",
            rollback_operation_id: operation,
            void_count: 1,
            replayed: true,
          });
        default:
          return reply({ message: "no synthetic fixture" }, 400);
      }
    });
    const button = (name) => page.getByRole("button", { name, exact: true });
    const text = (name) => page.getByText(name, { exact: true });
    await page.goto(origin + "/login");
    await checkReader?.(page, "login", ["Email", "Password", "Sign in"]);
    await page.getByLabel("Email", { exact: true }).fill(user.email);
    await page.getByLabel("Email", { exact: true }).press("Enter");
    const pw = page.getByLabel("Password", { exact: true });
    assert.equal(await pw.evaluate((e) => document.activeElement === e), true);
    await pw.fill("synthetic-password-only");
    await button("Sign in").click();
    await button("Check connection").click();
    await page.getByText(/service is responding/).waitFor();
    assert.equal(health, 1);
    assert.equal(attempts, 1);
    await button("Sign in").click();
    await page.waitForURL("**/home");
    console.log(
      "Network failure, manual health probe, no credential replay, keyboard focus and sign-in passed",
    );
    if (vaultScale) {
      const { measureVault } = await import("./vault-scale-runtime.mjs");
      const result = await measureVault(page, vault.backend, origin, vaultScale);
      assert.deepEqual(errors, []);
      return result;
    }
    // Separate browser sessions share local reminder storage for the same owner.
    async function login(tab, identity) {
      await tab.goto(origin + "/login");
      await tab.getByLabel("Email", { exact: true }).fill(identity.email);
      await tab.getByLabel("Password", { exact: true }).fill("synthetic-password-only");
      await tab.getByRole("button", { name: "Sign in", exact: true }).click();
      await tab.waitForURL("**/home");
    }
    const peer = await context.newPage();
    try {
      peer.setDefaultTimeout(9000);
      await login(peer, user);
      const peerButton = name => peer.getByRole("button", { name, exact: true });
      await peerButton("Dismiss reminder 2 of 2").waitFor();
      await button("Dismiss reminder 1 of 2").waitFor();
      await context.setOffline(true);
      await page.setViewportSize({ width: 360, height: 800 });
    await page.getByText("Reminders", { exact: true }).click();
    await page.waitForFunction(() => [...document.querySelectorAll('[aria-label="Dismiss reminder 1 of 2"]')]
      .some(el => el.getBoundingClientRect().top >= 0 && el.getBoundingClientRect().bottom <= innerHeight));
    await button("Dismiss reminder 1 of 2").click();
      await peerButton("Dismissed on this device (1)").click();
      await peerButton("Restore reminder 1 of 1").click();
      await button("Dismiss reminder 2 of 2").waitFor();
      assert.equal(await button("Dismissed on this device (1)").count(), 0);
    } finally {
      await context.setOffline(false);
      await peer.close();
    }
    console.log("Offline same-owner web tabs mirrored reminder dismissal and restore without reload");
    await page.goto(origin + "/vault");
    await text("Set up your Vault").waitFor();
    await page.getByRole("tab", { name: /Finance/ }).click();
    await page.waitForURL("**/finance");
    failRead = true;
    await page.getByRole("tab", { name: /Vault/ }).click();
    await button("Retry").waitFor();
    await page.getByText(/couldn’t reach the Vault service/).waitFor();
    assert.equal(await text("Checking status").count(), 0, "Failed Vault read still reports loading");
    assert.equal(await text("Status unavailable").count(), 1);
    assert.equal(await text("Set up your Vault").count(), 0);
    assert.equal(await button("Create encrypted Vault").count(), 0);
    failRead = false;
    await button("Retry").click();
    await text("Set up your Vault").waitFor();
    assert.equal(await text("Setup required").count(), 1);
    assert.equal(await text("Status unavailable").count(), 0);
    assert.equal(creates, 0);
    assert.ok(usageReads >= 3);
    console.log("Stale setup blocked, retry restored current state with no automatic initialization");

    const key = "lifeos.statement-import.v1." + user.id;
    const seed = (value) => page.evaluate(([k, v]) => sessionStorage.setItem(k, v), [key, value]);
    await seed("{");
    await page.goto(origin + "/statement-import");
    await button("Check again").waitFor();
    assert.equal(await button("Choose first statement").count(), 0);
    await seed(
      JSON.stringify({ owner: user.id, command: "rollback", batchId: batch, operationId: operation }),
    );
    await button("Check again").click();
    await button("Retry same rollback").click();
    await page.getByText(/Rollback outcome is unknown/).waitFor();
    await button("Retry same rollback").click();
    await text("Import result: rolled_back").waitFor();
    assert.deepEqual(
      rollbacks,
      [1, 2].map(() => ({ p_batch_id: batch, p_operation_id: operation })),
    );
    assert.equal(await page.evaluate((k) => sessionStorage.getItem(k), key), null);
    await button("Choose first statement").waitFor();
    console.log(
      "Damaged pending state blocked, retry reused original rollback and cleared pending state",
    );
    // Hold only the first synthetic file read until the screen has been backgrounded.
    await page.evaluate(() => {
      const original = File.prototype.stream;
      File.prototype.stream = function () {
        File.prototype.stream = original;
        const file = this;
        return new ReadableStream({
          start(controller) {
            window.finishTestRead = async () => {
              const bytes = new Uint8Array(await file.arrayBuffer());
              controller.enqueue(bytes);
              controller.close();
            };
          },
        });
      };
    });
    async function chooseCSV() {
      const picked = page.waitForEvent("filechooser");
      await button("Choose first statement").click();
      const chooser = await picked;
      const accepted = (await chooser.element().getAttribute("accept")).split(",");
      assert.ok(accepted.includes("text/comma-separated-values"));
      assert.ok(accepted.includes("text/csv"));
      await chooser.setFiles({
        name: "synthetic.csv",
        mimeType: "text/comma-separated-values",
        buffer: Buffer.from(
          "Date,Description,Reference,Debit,Credit,Balance\n2026-01-02,PrivateSynthetic,RefPrivate,,100.00,100.00\n",
        ),
      });
    }
    await chooseCSV();
    await page.waitForFunction(() => typeof window.finishTestRead === "function");
    await page.evaluate(async () => {
      Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
      delete document.visibilityState;
      document.dispatchEvent(new Event("visibilitychange"));
      await window.finishTestRead();
      delete window.finishTestRead;
    });
    await page.getByText(/Statement review was cleared/).waitFor();
    await button("Choose first statement").click({ trial: true });
    assert.equal(await button("Replace first statement").count(), 0);
    assert.equal(await text("Statement 1 mapping and period").count(), 0);
    console.log("Backgrounding discarded an unfinished file read");
    await chooseCSV();
    await text("Synthetic Salary").click();
    await page.getByText(/I understand this import/).click();
    await button("Load current balances and duplicate matches").click();
    await button("Refresh balances and duplicate matches").waitFor();
    await button("Confirm reviewed import").click();
    await button("Retry same confirmation").click();
    await text("Import result: committed").waitFor();
    assert.equal(confirmations.length, 2);
    assert.deepEqual(confirmations[0], confirmations[1]);
    assert.doesNotMatch(JSON.stringify(confirmations), /PrivateSynthetic|RefPrivate|synthetic\.csv/);
    assert.equal(await page.evaluate((k) => sessionStorage.getItem(k), key), null);
    await button("Choose first statement").waitFor();
    console.log("CSV retry reused identical reviewed payload without raw evidence");
    await seed(
      JSON.stringify({ owner: user.id, command: "confirm", operationId: batch, batchId: batch }),
    );
    await page.reload();
    await text("Import result: committed").waitFor();
    await button("Choose first statement").waitFor();
    assert.equal(await page.evaluate((k) => sessionStorage.getItem(k), key), null);
    assert.equal(confirmations.length, 2);
    console.log("Restart reconciled pending confirmation without replay");
    await page.goto(origin + "/vault");
    const phrase = "Synthetic vault phrase 123";
    const input = page.getByLabel("Vault passphrase", { exact: true });
    await checkReader?.(page, "setup", ["Vault passphrase", "Confirm Vault passphrase", "Create encrypted Vault"]);
    const setupSize = page.viewportSize();
    await page.setViewportSize({ width: 320, height: 800 });
    for (const label of ["Backup passphrase", "Backup recovery key"]) {
      const box = await button(label).boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= 320 && box.height >= 48, label);
    }
    await page.setViewportSize(setupSize);
    await input.fill(phrase);
    await page.getByLabel("Confirm Vault passphrase", { exact: true }).fill(phrase);
    await button("Create encrypted Vault").click();
    await text("Save your recovery key").waitFor();
    await page.getByText(/I saved the recovery key separately/).click();
    await button("Continue to Vault").click();
    await text("Storage").waitFor();
    await text("Unlocked").waitFor();
    const storageBox = await text("Storage").boundingBox();
    const restoreBox = await text("Restore an encrypted backup").boundingBox();
    assert.ok(storageBox && restoreBox && storageBox.y < restoreBox.y);
    await page.getByRole("tab", { name: /Home/ }).click();
    await page.waitForURL("**/home");
    await page.getByRole("tab", { name: /Vault/ }).click();
    await text("Unlock your Vault").waitFor();
    await text("Locked").waitFor();
    await checkReader?.(page, "locked Vault", ["Vault passphrase", "Unlock Vault", "Use recovery key"]);
    await input.fill(phrase + "x");
    await button("Unlock Vault").click();
    await page.getByText(/Check capitalization and spaces/).waitFor();
    await input.fill(phrase);
    await button("Unlock Vault").click();
    await text("Storage").waitFor();
    assert.equal(creates, 1);
    console.log("Synthetic setup, tab lock, safe unlock error and correct retry passed");
    await verifyVaultFiles(page, vault, phrase, checkReader);
    await page.goto(origin + "/home");
    await button("Check Vault storage").waitFor();
    const beforeCheck = usageReads;
    const beforeList = vault.state.calls.filter(c => c.name === "list_vault_entries").length;
    failRead = true;
    await button("Check Vault storage").click();
    await button("Retry Vault status").waitFor();
    assert.equal(await text("Vault setup hasn’t been completed.").count(), 0);
    failRead = false;
    await button("Retry Vault status").click();
    await text("0 B used · 800.0 MB available").waitFor();
    assert.equal(usageReads, beforeCheck + 2);
    assert.equal(vault.state.calls.filter(c => c.name === "list_vault_entries").length, beforeList);
    await button("Hide balances").click();
    assert.equal(await button("Check Vault storage").count(), 0);
    assert.equal(await text("0 B used · 800.0 MB available").count(), 0);
    await button("Show balances").click();
    await button("Check Vault storage").waitFor();
    assert.equal(await text("0 B used · 800.0 MB available").count(), 0);
    console.log("On-demand Vault storage, failure recovery, privacy and no document reads passed");
    for (const width of [320, 360, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      for (const index of [1, 2]) {
        const target = button(`Dismiss reminder ${index} of 2`);
        await target.waitFor();
        const box = await target.boundingBox();
        assert.ok(box.height >= 48 && box.width >= 48 && box.x >= 0 && box.x + box.width <= width);
      }
    }
    await button("Dismiss reminder 1 of 2").click();
    await button("Dismissed on this device (1)").waitFor();
    await page.reload();
    await button("Dismissed on this device (1)").click();
    // Simulate a completed save from a different tab while this list is open.
    const otherKey = "a".repeat(64);
    const historyKey = await page.evaluate((key) => {
      const name = Object.keys(localStorage).find(name => name.startsWith("reminders."));
      if (!name) throw Error("Missing reminder history");
      const rows = JSON.parse(localStorage.getItem(name));
      localStorage.setItem(name, JSON.stringify([...rows, { key, at: rows[0].at }]));
      return name;
    }, otherKey);
    await button("Restore reminder 1 of 1").click();
    await button("Dismiss reminder 2 of 2").waitFor();
    const remaining = await page.evaluate(name => JSON.parse(localStorage.getItem(name)), historyKey);
    assert.deepEqual(remaining.map(row => row.key), [otherKey]);
    await button("Hide balances").click();
    assert.equal(await page.getByText(/Synthetic food|Synthetic travel/).count(), 0);
    console.log("Reminder target sizes, reload, restore and hidden balances passed");

    await text("Show balances to see Finance reminders here.").waitFor();
    assert.equal(await text("2 active").count(), 0);
    assert.equal(await button("Show seven-day forecast").count(), 0);
    const reminderSwitch = page.getByLabel("In-app reminders", { exact: true });
    await reminderSwitch.click();
    await text("Could not confirm the change. Refresh to check the saved setting.").waitFor();
    await button("Preferences unavailable · Refresh").click();
    await text("Finance reminders are off.").waitFor();
    assert.equal(preferenceWrites.length, 1);
    await page.reload();
    await text("Finance reminders are off.").waitFor();
    assert.equal(await text("Finance reminders").count(), 0);
    await reminderSwitch.click();
    await button("Dismiss reminder 2 of 2").waitFor();
    assert.deepEqual(preferenceWrites, [false, true].map((enabled, i) => ({
      p_expected_revision: i + 1, p_notifications_enabled: enabled,
      p_balance_hidden: false, p_generic_push_preview: true,
    })));
    await button("Hide balances").click();
    await text("Show balances to see Finance reminders here.").waitFor();
    console.log("Lost reminder save reply reconciled without replay and preserved privacy settings");

    // Roll the synthetic clock back one month and wake the page twice in the
    // same event loop. Only the first wake should start a new dashboard read.
    const before = periods.length;
    const [year, month] = periods.at(-1).p_period_start.split("-").map(Number);
    const previous = new Date(Date.UTC(year, month - 2, 1));
    await page.evaluate((instant) => {
      // Preserve Date.now, auth deadlines and animation timers in this isolated context.
      const OriginalDate = Date;
      window.Date = class extends OriginalDate {
        constructor(...args) { super(...(args.length ? args : [instant])); }
      };
    }, previous.getTime());
    const summary = page.waitForResponse(res => new URL(res.url()).pathname === "/rest/v1/rpc/get_dashboard_summary");
    await page.evaluate(() => {
      document.dispatchEvent(new Event("visibilitychange"));
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await summary;
    await button("Show balances").waitFor();
    assert.equal(periods.length, before + 1);
    assert.equal(periods.at(-1).p_period_start, previous.toISOString().slice(0, 10));
    assert.equal(await page.getByText(/Synthetic food|Synthetic travel/).count(), 0);
    console.log("Reporting month correction coalesced two wake events and preserved privacy");
    // Full navigation below restores the native constructor.
    await page.setViewportSize({ width: 320, height: 740 });
    await page.goto(origin + "/quick-add");
    await checkReader?.(page, "Quick Add", ["Add expense", "Add income", "Transfer money"]);
    await button("Add expense").click();
    await page.waitForURL(url => url.pathname === "/finance" && url.searchParams.get("action") === "Add expense");
    for (const width of [320, 360, 412]) {
      await page.setViewportSize({ width, height: 740 });
      for (const kind of ["expense", "income", "transfer"]) {
        const control = button(kind);
        await control.waitFor();
        const box = await control.boundingBox();
        assert.ok(box.width >= 48 && box.height >= 48 && box.x >= 0 && box.x + box.width <= width,
          "Quick Add " + kind + " target at " + width + "px");
      }
    }
    console.log("Quick Add targets passed at 320, 360 and 412px");
    await page.setViewportSize({ width: 320, height: 740 });
    await page.goto(origin + "/finance-history");
    await text("Page 1 · 1 record").waitFor();
    const item = page.getByText(/Lengthy synthetic purchase/);
    assert.ok((await item.boundingBox()).y < 740);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
    await button("Filters and sort").click();
    await button("Voided").click();
    await text("No transactions match these filters.").waitFor();
    await page.getByLabel("From date YYYY-MM-DD", { exact: true }).fill("2026-02-30");
    await text("Use a valid date in YYYY-MM-DD format.").waitFor();
    await button("Clear filters").click();
    await text("Page 1 · 1 record").waitFor();
    await button("Hide filters").click();
    assert.equal(await button("Voided").count(), 0);
    console.log("Narrow history, singular count, status filter, invalid date and reset passed");
    await page.goto(origin + "/finance-reports");
    await button("Export CSV").waitFor();
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 820 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      await onReportLayout?.(page, width);
      for (const name of ["Show report", "This month", "All accounts", "All categories", "Export CSV"]) {
        const box = await button(name).boundingBox();
        assert.ok(box && box.height >= 48 && box.x >= 0 && box.x + box.width <= width, name + " at " + width);
      }
    }
    await page.setViewportSize({ width: 320, height: 740 });
    await page.getByLabel("Report start", { exact: true }).fill("2026-01-01");
    await page.getByLabel("Report end", { exact: true }).fill("2026-02-01");
    assert.equal(await button("Export CSV").isEnabled(), false);
    await button("Show report").click();
    await button("Synthetic Bank").click();
    await button("Synthetic Salary").click();
    const transfer = page.waitForEvent("download");
    await button("Export CSV").click();
    const report = await transfer;
    assert.equal(report.suggestedFilename(), "lifeos-finance-2026-01-01-2026-02-01.csv");
    const raw = fs.readFileSync(await report.path());
    await report.delete();
    assert.equal(raw.subarray(0, 3).toString("hex"), "efbbbf");
    assert.equal(raw.toString("utf8").slice(1), [
      '"Date","Type","Amount INR","Status","Account","Destination","Category","Description"',
      `"2026-01-04T05:00:00Z","income","456.78","posted","Synthetic Bank","","Synthetic Salary","'=1+2, ""test""\nsecond line"`,
      '"2026-01-01T05:00:00Z","income","0.07","void","Synthetic Bank","","Synthetic Salary","Café"',
      "",
    ].join("\r\n"));
    await text("Download requested for 2 transactions. Check your browser’s downloads.").waitFor();
    assert.equal(reportReads.length, 1);
    const [read] = reportReads;
    assert.equal(read.get("or"), "(account_id.eq." + account + ",destination_account_id.eq." + account + ")");
    assert.equal(read.get("category_id"), "eq.50000000-0000-4000-8000-000000000005");
    assert.deepEqual(read.getAll("occurred_at"), [
      "gte.2025-12-31T18:30:00.000Z", "lt.2026-01-31T18:30:00.000Z",
    ]);
    assert.equal(read.has("status"), false);
    console.log("Downloaded UTF-8 CSV passed filters, local date bounds, exact amounts, voids and formula escaping");
    await page.goto(origin + "/finance-analytics");
    await text("Monthly trends").waitFor();
    await text("Net savings").waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
    await page.getByLabel("Report end date", { exact: true }).fill("2026-02-30");
    assert.equal(await text("Monthly trends").count(), 0);
    await button("Show report").click();
    await text("Enter a valid start and end date.").waitFor();
    await button("This month").click();
    await text("Monthly trends").waitFor();
    console.log("Reports fit narrow and wide screens. Edited dates hide old insights and This month recovers an invalid range.");

    checkingClassification = true;
    await page.goto(origin + "/finance-classification");
    const merchant = page.getByLabel("Merchant mapping", { exact: true });
    const reset = button("Reset this device's classification settings");
    const remove = button("Remove Merchant mappings Local Rail");
    await text("On this device").waitFor();
    await checkReader?.(page, "classification", ["Merchant mapping", "keyword", "Training example"]);
    await page.getByText(/at least 6 usable training examples/).waitFor();
    await merchant.fill("Local Rail", { timeout: 8000 });
    assert.equal(await button("Synthetic Salary").count(), 0);
    await button("Synthetic Travel").click();
    await button("Save locally").click();
    await remove.waitFor({ timeout: 5000 });
    await page.reload();
    await remove.waitFor({ timeout: 5000 });
    await page.goto(origin + "/finance?action=Add%20expense&request=1");
    const note = page.getByLabel("Note optional", { exact: true });
    await note.fill("Local Rail ticket");
    const accept = button("Confirm suggested category: Synthetic Travel");
    await accept.waitFor();
    const suggestion = await page.getByText(/Synthetic Travel suggested/).innerText();
    assert.match(suggestion, /merchant mapping/);
    assert.doesNotMatch(suggestion, /\d+%/);
    await note.fill("unknown purchase");
    await page.getByText(/You have 0 usable examples across 0 categories/).waitFor();
    assert.equal(await accept.count(), 0);
    await note.fill("Local Rail ticket");
    await accept.click();
    await text("Suggested category confirmed. You can save this expense.").waitFor();
    assert.deepEqual(classificationWrites, []);
    await page.goto(origin + "/finance-classification");
    await remove.waitFor();
    console.log("Expense suggestion explained, stale choice cleared and confirmation made no transaction write");
    // Both tabs share localStorage. Auth and classification must remain owner-scoped.
    const second = await context.newPage();
    try {
      second.setDefaultTimeout(10000);
      await login(second, otherUser);
      await second.goto(origin + "/finance-classification");
      const secondMerchant = second.getByLabel("Merchant mapping", { exact: true });
      await secondMerchant.waitFor();
      assert.equal(await second.getByText("None saved.", { exact: true }).count(), 3);
      assert.equal(await second.getByText("Local Rail", { exact: true }).count(), 0);
      await secondMerchant.fill("Other Bus");
      await second.getByRole("button", { name: "Synthetic Travel", exact: true }).click();
      await second.getByRole("button", { name: "Save locally", exact: true }).click();
      await second.getByRole("button", { name: "Remove Merchant mappings Other Bus" }).waitFor();
      await page.reload();
      await remove.waitFor();
      assert.equal(await button("Remove Merchant mappings Other Bus").count(), 0);
    } finally {
      await second.close();
    }
    console.log("Two synthetic owners kept separate sessions and classification rules in shared browser storage");
    await reset.click();
    await button("Cancel").click();
    await remove.waitFor();
    const targets = [button("merchant"), button("keyword"), button("Training example"), button("Synthetic Travel"), remove];
    const sizes = await Promise.all(targets.map(target => target.boundingBox()));
    await remove.click();
    await remove.waitFor({ state: "detached" });
    await button("keyword").click();
    await page.getByLabel("Keyword phrase", { exact: true }).fill("rail trip");
    await button("Synthetic Travel").click();
    await button("Save locally").click();
    await text("rail trip").waitFor();
    await reset.click();
    await button("Confirm reset").click();
    await text("rail trip").waitFor({ state: "detached" });
    await page.reload();
    await merchant.waitFor();
    assert.equal(await text("None saved.").count(), 3);
    assert.deepEqual(classificationWrites, []);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
    for (const box of sizes) {
      assert.ok(box && box.height >= 48 && box.width >= 48 && box.x >= 0 && box.x + box.width <= 320,
        "Classification targets " + JSON.stringify(sizes));
    }
    await button("Training example").click();
    const trainingInput = page.getByLabel("Labeled expense text", { exact: true });
    for (const [category, entries] of [
      ["Synthetic Travel", ["Local Rail 123", "Local Rail 456", "Metro fare"]],
      ["Synthetic Meals", ["Lunch counter", "Canteen meal", "Dinner cafe"]],
    ]) {
      for (const entry of entries) {
        await trainingInput.fill(entry);
        await button(category).click();
        await button("Save locally").click();
        await text(entry).waitFor();
      }
    }
    await page.goto(origin + "/finance?action=Add%20expense&request=2");
    await note.fill("Local Rail 123");
    await page.getByText(/matches a saved training example/).waitFor();
    await accept.waitFor();
    await note.fill("Local Rail 987");
    await page.getByText(/except for long numbers/).waitFor();
    await accept.waitFor();
    await note.fill("unfamiliar vendor");
    await page.getByText(/does not match your local training examples/).waitFor();
    assert.equal(await accept.count(), 0);
    await page.goto(origin + "/finance-classification");
    await reset.click();
    await button("Confirm reset").click();
    await text("Local Rail 123").waitFor({ state: "detached" });
    assert.deepEqual(classificationWrites, []);
    console.log("Training example, reference match, manual confirmation gate and unknown vendor passed");
    checkingClassification = false;
    for (const mode of ["complete", "extended", "cap", "partial", "duplicate", "sparse"]) {
      forecastMode = mode;
      await page.goto(origin + "/finance-forecast");
      const complete = ["complete", "extended", "cap"].includes(mode);
      await text(complete ? "Method and coverage" : "More history needed").waitFor({ timeout: 7000 });
      assert.equal(await text("Expected net flow").count(), complete ? 7 : 0);
      assert.equal(await page.getByText(/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)$/).count(), complete ? 7 : 0);
      assert.equal(await text("Seven-day net flow").count(), complete ? 1 : 0);
      if (complete) {
        await page.getByText(/75% of the median and 25% of the average/).waitFor();
        const extended = page.getByText(/full eight weeks each contribute half/);
        assert.equal(await extended.count(), mode === "extended" ? 1 : 0);
        await text("Previous 7 complete days").waitFor();
        await text("Next 7 days · estimate").waitFor();
        await page.getByText(/Estimates can lag sudden changes/).waitFor();
      }
      if (mode === "sparse") await page.getByText(/At least 12 posted/).waitFor();
    }
    forecastMode = "large";
    await button("Refresh forecast").click();
    await text("Projected total balance").first().waitFor();
    for (const width of [320, 360, 412, 1280]) {
      await page.setViewportSize({ width, height: 740 });
      const rows = await text("Projected total balance").evaluateAll(labels => labels.map(label => {
        const amount = label.nextElementSibling.getBoundingClientRect();
        const parent = label.parentElement.getBoundingClientRect();
        return amount.left >= parent.left - 1 && amount.right <= parent.right + 1;
      }));
      assert.equal(rows.length, 7);
      assert.ok(rows.every(Boolean), "Forecast amount overflow at " + width);
    }
    forecastMode = "failure";
    await button("Refresh forecast").click();
    await button("Retry").waitFor();
    assert.equal(await text("Projected total balance").count(), 0);
    forecastMode = "complete";
    await button("Retry").click();
    await text("Method and coverage").waitFor();
    await page.setViewportSize({ width: 320, height: 740 });
    forecastMode = undefined;
    console.log("Large forecast balances fit four widths and failed refresh cleared old projections");
    assert.ok(forecastFields.length >= 3);
    for (const fields of forecastFields) assert.equal(fields, "id,kind,amount_minor,occurred_at,status");
    console.log("Forecast omitted notes and withheld estimates for partial and duplicate history.");
    await page.goto(origin + "/home");
    const signOut = button("Sign out of this session");
    await signOut.waitFor();
    await signOut.scrollIntoViewIfNeeded();
    const box = await signOut.boundingBox();
    assert.ok(box && box.height >= 48 && box.x >= 0 && box.x + box.width <= 320);
    await signOut.click();
    await button("Sign in").waitFor();
    assert.deepEqual(logouts, [["POST", "local"]]);
    await page.goto(origin + "/home");
    await button("Sign in").waitFor();
    console.log("Narrow session sign-out stayed local and protected Home on re-entry");
    await login(page, otherUser);
    await button("Dismiss reminder 1 of 2").click();
    await button("Dismissed on this device (1)").waitFor();
    checkingClassification = true;
    await page.goto(origin + "/finance-classification");
    // A closed tab's sessionStorage is gone. Seed a rule in this tab so
    // account isolation cannot pass simply because the tab was discarded.
    await merchant.waitFor();
    assert.equal(await text("None saved.").count(), 3);
    await merchant.fill("Other Bus");
    await button("Synthetic Travel").click();
    await button("Save locally").click();
    await button("Remove Merchant mappings Other Bus").waitFor();
    await page.reload();
    await button("Remove Merchant mappings Other Bus").waitFor();
    checkingClassification = false;
    assert.deepEqual(classificationWrites, []);
    await page.goto(origin + "/home");
    await signOut.click();
    await button("Sign in").waitFor();
    await login(page, user);
    await button("Dismiss reminder 2 of 2").waitFor();
    assert.equal(await button("Dismissed on this device (1)").count(), 0);
    checkingClassification = true;
    await page.goto(origin + "/finance-classification");
    await button("Synthetic Travel").waitFor();
    assert.equal(await text("None saved.").count(), 3);
    assert.equal(await button("Remove Merchant mappings Other Bus").count(), 0);
    assert.deepEqual(logouts, [["POST", "local"], ["POST", "local"]]);
    console.log("Same-tab account switching isolated reminder history and classification rules");
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
}
