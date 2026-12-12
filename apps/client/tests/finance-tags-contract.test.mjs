import test from "node:test";
import assert from "node:assert/strict";
import { parseTags, parseTagLinks } from "../src/features/finance/data/financeTagsContract.ts";

test("tag reads accept numeric or string revisions and empty assignments", () => {
  assert.equal(parseTags([{ id: "one", name: "Bills", revision: "2" }])[0].revision, 2);
  assert.deepEqual(parseTagLinks([]), []);
  assert.deepEqual(parseTagLinks([{ tag_id: "one" }]), ["one"]);
});
test("tag contract rejects missing names and invalid links", () => {
  assert.throws(() => parseTags([{ id: "one", name: null, revision: 1 }]), /invalid/);
  assert.throws(() => parseTagLinks([{ tag_id: null }]), /invalid/);
});
