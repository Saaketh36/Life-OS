import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import {
  statementPdfWorkerCspHash,
  statementPdfWorkerHtml as html,
} from "../src/features/finance/data/statementPdfWorkerAssets.generated.ts";

test("the CSP attribute ends before the offline parser assets and authorizes only the expected bootstrap", () => {
  const policy = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"<>]+)"><\/head>/)?.[1];
  assert.ok(policy, "A malformed CSP tag can swallow the worker asset container");
  const script = html.match(/<script type="module">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script);
  const digest = createHash("sha256").update(script).digest("base64");
  assert.equal(digest, statementPdfWorkerCspHash);
  const directives = policy.split(";").map(value => value.trim());
  for (const required of ["default-src 'none'", "connect-src 'none'", "worker-src blob:",
    "script-src 'sha256-" + digest + "' blob:"]) {
    assert.ok(directives.includes(required), required);
  }
  const payload = html.match(/<div id="statement-worker-assets" hidden>([^<]+)<\/div>/)?.[1];
  assert.ok(payload);
  const workers = JSON.parse(payload);
  assert.ok(workers.pdf && workers.xlsx);
});
