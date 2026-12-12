import test from "node:test";
import assert from "node:assert/strict";

let noble;
try {
  noble = {
    ...(await import("@noble/hashes/pbkdf2.js")),
    ...(await import("@noble/hashes/sha2.js")),
  };
} catch (error) {
  if (error?.code !== "ERR_MODULE_NOT_FOUND" && error?.code !== "ERR_PACKAGE_PATH_NOT_EXPORTED") throw error;
}

test("@noble/hashes SHA-256 and PBKDF2-HMAC-SHA-256 match published test vectors", {
  skip: noble ? false : "@noble/hashes@2.4.0 is not installed in this workspace",
}, () => {
  const encoder = new TextEncoder();
  assert.equal(Buffer.from(noble.sha256(encoder.encode("abc"))).toString("hex"),
    "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  assert.equal(Buffer.from(noble.pbkdf2(noble.sha256, encoder.encode("password"), encoder.encode("salt"), {
    c: 1, dkLen: 32,
  })).toString("hex"), "120fb6cffcf8b32c43e7225256c4f837a86548c92ccc35480805987cb70be17b");
  assert.equal(Buffer.from(noble.pbkdf2(noble.sha256, encoder.encode("password"), encoder.encode("salt"), {
    c: 2, dkLen: 32,
  })).toString("hex"), "ae4d0c95af6b46d32d0adff928f06dd02a303f8ef3c251dfd6e2d85a95474c43");
});
