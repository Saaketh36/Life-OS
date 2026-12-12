import test from "node:test";
import assert from "node:assert/strict";
import { syncAuthRefreshLifecycle } from "../src/features/auth/authRefreshLifecycle.ts";

test("auth refresh lifecycle rejection is handled and logged without backend details", async () => {
  const diagnostics = [];
  const auth = {
    startAutoRefresh: async () => { throw new Error("secret token and backend response"); },
    stopAutoRefresh: async () => { throw new Error("secure storage detail"); },
  };

  await assert.doesNotReject(syncAuthRefreshLifecycle(auth, true, (entry) => diagnostics.push(entry)));
  await assert.doesNotReject(syncAuthRefreshLifecycle(auth, false, (entry) => diagnostics.push(entry)));
  assert.deepEqual(diagnostics, [
    { operation: "start", appState: "active" },
    { operation: "stop", appState: "background" },
  ]);
  assert.doesNotMatch(JSON.stringify(diagnostics), /secret|backend|storage/i);
});
