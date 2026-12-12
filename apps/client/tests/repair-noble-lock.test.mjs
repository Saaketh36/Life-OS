import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const { compare, inspect, removeStaleEntry } = require("../scripts/repair-noble-lock-guard.cjs");

const packageVersion = "2.4.0";
const tarball = "https://registry.npmjs.org/@noble/hashes/-/hashes-2.4.0.tgz";
const oldIntegrity = "sha512-old-reviewed-fixture-integrity";
const newIntegrity = "sha512-new-registry-fixture-integrity";
const targetKey = "node_modules/@noble/hashes";
const officialMetadata = {
  name: "@noble/hashes",
  version: packageVersion,
  license: "MIT",
  engines: { node: ">= 20.19.0" },
  funding: "https://paulmillr.com/funding/",
  dist: { tarball, integrity: newIntegrity },
};

function withFixture(run) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "lifeos-noble-lock-fixture-"));
  const manifestPath = path.join(directory, "package.json");
  const beforePath = path.join(directory, "package-lock-before.json");
  const currentPath = path.join(directory, "package-lock.json");
  const metadataPath = path.join(directory, "registry-package.json");
  const manifest = { name: "lifeos-fixture", dependencies: { "@noble/hashes": packageVersion } };
  const lock = {
    name: "lifeos-fixture",
    lockfileVersion: 3,
    packages: {
      "": { name: "lifeos-fixture", version: "0.1.0", dependencies: { "@noble/hashes": packageVersion } },
      [targetKey]: {
        version: packageVersion,
        resolved: tarball,
        integrity: oldIntegrity,
        license: "MIT",
        engines: { node: "^20.19.0 || >=22.12.0" },
      },
      "node_modules/keep-me": { version: "1.2.3", resolved: "https://registry.npmjs.org/keep-me/-/keep-me-1.2.3.tgz", integrity: "sha512-keep" },
    },
    otherLockData: { preserve: true },
  };
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  fs.writeFileSync(beforePath, `${JSON.stringify(lock, null, 2)}\n`);
  fs.copyFileSync(beforePath, currentPath);
  fs.writeFileSync(metadataPath, `${JSON.stringify(officialMetadata, null, 2)}\n`);
  try {
    run({ directory, manifestPath, beforePath, currentPath, metadataPath, lock });
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

function simulatedNpmResolution(lockPath, overrides = {}) {
  const lock = JSON.parse(fs.readFileSync(lockPath, "utf8"));
  lock.packages[targetKey] = {
    version: packageVersion,
    resolved: tarball,
    integrity: newIntegrity,
    license: "MIT",
    engines: { node: ">= 20.19.0" },
    funding: { url: "https://paulmillr.com/funding/" },
    ...overrides,
  };
  fs.writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`);
}

function compareFixture(beforePath, currentPath, metadataPath) {
  return compare(beforePath, currentPath, metadataPath, packageVersion, tarball, oldIntegrity, newIntegrity);
}

test("preserves the empty root key and accepts only registry-verified engines and funding metadata", () => {
  withFixture(({ manifestPath, beforePath, currentPath, metadataPath }) => {
    assert.match(inspect(manifestPath, currentPath, packageVersion, tarball, oldIntegrity), /baseline/);
    assert.match(removeStaleEntry(currentPath, packageVersion, tarball, oldIntegrity), /only the stale/);
    const afterRemoval = JSON.parse(fs.readFileSync(currentPath, "utf8"));
    assert.equal(Object.hasOwn(afterRemoval.packages, ""), true);
    assert.deepEqual(afterRemoval.packages[""], JSON.parse(fs.readFileSync(beforePath, "utf8")).packages[""]);

    simulatedNpmResolution(currentPath);
    assert.match(compareFixture(beforePath, currentPath, metadataPath), /Targeted lock comparison passed/);
  });
});

test("preflight refuses a changed stale entry without modifying fixture manifests", () => {
  withFixture(({ manifestPath, currentPath }) => {
    const lock = JSON.parse(fs.readFileSync(currentPath, "utf8"));
    lock.packages[targetKey].integrity = "sha512-unexpected";
    const changed = `${JSON.stringify(lock, null, 2)}\n`;
    fs.writeFileSync(currentPath, changed);
    const manifestBefore = fs.readFileSync(manifestPath, "utf8");
    const lockBefore = fs.readFileSync(currentPath, "utf8");

    assert.throws(() => inspect(manifestPath, currentPath, packageVersion, tarball, oldIntegrity), /refusing repair/);
    assert.equal(fs.readFileSync(manifestPath, "utf8"), manifestBefore);
    assert.equal(fs.readFileSync(currentPath, "utf8"), lockBefore);
  });
});

test("rejects unrelated dependency or empty-root changes with field paths", () => {
  withFixture(({ beforePath, currentPath, metadataPath }) => {
    simulatedNpmResolution(currentPath);
    const lock = JSON.parse(fs.readFileSync(currentPath, "utf8"));
    lock.packages["node_modules/keep-me"].version = "9.9.9";
    fs.writeFileSync(currentPath, JSON.stringify(lock, null, 2));
    assert.throws(() => compareFixture(beforePath, currentPath, metadataPath), /keep-me.*version/);

    lock.packages["node_modules/keep-me"].version = "1.2.3";
    lock.packages[""].version = "0.2.0";
    fs.writeFileSync(currentPath, JSON.stringify(lock, null, 2));
    assert.throws(() => compareFixture(beforePath, currentPath, metadataPath), /packages.*version/);
  });
});

test("rejects security-sensitive Noble dependency metadata changes", () => {
  withFixture(({ beforePath, currentPath, metadataPath }) => {
    simulatedNpmResolution(currentPath, { dependencies: { "unexpected-dependency": "*" } });
    assert.throws(() => compareFixture(beforePath, currentPath, metadataPath), /security-sensitive Noble field.*dependencies/);
  });
});

test("rejects engines or funding values that do not match the official registry manifest", () => {
  withFixture(({ beforePath, currentPath, metadataPath }) => {
    simulatedNpmResolution(currentPath, { engines: { node: "*" } });
    assert.throws(() => compareFixture(beforePath, currentPath, metadataPath), /does not match official registry manifest.*engines/);

    simulatedNpmResolution(currentPath, { funding: { url: "https://attacker.invalid/sponsor" } });
    assert.throws(() => compareFixture(beforePath, currentPath, metadataPath), /does not match official registry manifest.*funding/);
  });
});

test("rejects any tarball, version or SHA-512 mismatch regardless of metadata fields", () => {
  withFixture(({ beforePath, currentPath, metadataPath }) => {
    simulatedNpmResolution(currentPath, { resolved: "https://attacker.invalid/hashes.tgz" });
    assert.throws(() => compareFixture(beforePath, currentPath, metadataPath), /security-sensitive identity.*resolved/);

    simulatedNpmResolution(currentPath, { integrity: "sha512-unverified" });
    assert.throws(() => compareFixture(beforePath, currentPath, metadataPath), /security-sensitive identity.*integrity/);
  });
});
