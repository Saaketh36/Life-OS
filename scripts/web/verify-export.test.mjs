import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pagesRedirects, verifyExport } from "./verify-export.mjs";

const env = {
  EXPO_PUBLIC_SUPABASE_URL: "https://isolated-example.supabase.co",
  EXPO_PUBLIC_SUPABASE_ANON_KEY: "sb_publishable_exampleonly",
};
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), "lifeos-web-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, "_expo/static/js/web"), { recursive: true });
  await mkdir(join(root, "transaction"));
  for (const route of [
    "index",
    "login",
    "recover",
    "reset-password",
    "home",
    "finance",
    "finance-history",
    "finance-classification",
    "finance-forecast",
    "finance-reports",
    "transaction/[id]",
    "statement-import",
    "vault",
  ]) {
    await writeFile(
      join(root, route + ".html"),
      '<script defer src="/_expo/static/js/web/app.js"></script>',
    );
  }
  await writeFile(join(root, "_expo/static/js/web/app.js"), JSON.stringify(env));
  return root;
}

test("requires the expected configuration, a recovery route and referenced scripts", async (t) => {
  const root = await fixture(t);
  assert.equal((await verifyExport(root, { env })).mode, "candidate");
  await assert.rejects(verifyExport(root, { synthetic: true }), /does not match/);
  await rm(join(root, "reset-password.html"));
  await assert.rejects(verifyExport(root, { env }), /route missing/);
  await writeFile(join(root, "reset-password.html"), "Example");
  await rm(join(root, "_expo/static/js/web/app.js"));
  await assert.rejects(verifyExport(root, { env }), /bundle/);
});
test("rejects native artifacts, accidental secrets and synthetic builds", async (t) => {
  const root = await fixture(t);
  for (const file of [".env", "app.hbc", "app.apk", "credentials.json", "report.csv", "entry.js.map"]) {
    await writeFile(join(root, file), "fixture");
    await assert.rejects(verifyExport(root, { env }), /Unexpected artifact/);
    await rm(join(root, file));
  }
  for (const sample of [
    "sb_secret_" + "a".repeat(16),
    "-----BEGIN " + "PRIVATE KEY-----",
    "postgres://user:pass@localhost",
    "eyJ0eXAiOiJKV1QifQ." +
      Buffer.from(JSON.stringify({ role: "service_role" })).toString("base64url") +
      ".sample",
  ]) {
    await writeFile(join(root, "extra.js"), sample);
    await assert.rejects(verifyExport(root, { env }), /credential|Non-public/);
  }
  await writeFile(join(root, "extra.js"), "https://lifeos-test.supabase.co");
  await assert.rejects(verifyExport(root, { env }), /Synthetic/);
});

test("Pages rules allow only same-route aliases", async t => {
  const root = await fixture(t);
  const { readdir } = await import("node:fs/promises");
  const rules = pagesRedirects(await readdir(root));
  assert.ok(rules.includes("/home/ /home 302\n"));
  assert.ok(rules.includes("/vault/index.html /vault 302\n"));
  const file = join(root, "_redirects");
  await writeFile(file, rules);
  await verifyExport(root, { env });
  await writeFile(file, rules + "/home https://example.com 302\n");
  await assert.rejects(verifyExport(root, { env }), /Unexpected Pages redirects/);
});

test("Vercel output preserves bookmarks, assets and deep links without Pages metadata", async t => {
  const { prepareVercel } = await import("./prepare-vercel.mjs");
  const { readFile, readdir } = await import("node:fs/promises");
  const root = await fixture(t);
  await writeFile(join(root, "_redirects"), pagesRedirects(await readdir(root)));
  const project = await mkdtemp(join(tmpdir(), "lifeos-vercel-test-"));
  t.after(() => rm(project, { recursive: true, force: true }));
  await prepareVercel(root, project, env);
  const out = join(project, ".vercel/output");
  const config = JSON.parse(await readFile(join(out, "config.json"), "utf8"));
  const route = path => config.routes.find(r => !r.continue && new RegExp(r.src).test(path));
  assert.equal(route("/vault/index.html").headers.Location, "/vault");
  assert.equal(route("/finance/").status, 302);
  assert.equal(route("/home").dest, "/home.html");
  assert.equal(route("/transaction/123").dest, "/index.html");
  assert.equal(route("/_expo/static/js/web/app.js"), undefined);
  assert.ok(!(await readdir(join(out, "static"))).includes("_redirects"));
  await assert.rejects(prepareVercel(root, project, env), /EEXIST/);
});
