"use strict";

const fs = require("node:fs");

const PACKAGE_NAME = "@noble/hashes";
const LOCK_KEY = "node_modules/@noble/hashes";
const APPROVED_METADATA_FIELDS = new Set(["license", "engines", "funding"]);
const SECURITY_SENSITIVE_FIELDS = new Set([
  "version", "resolved", "integrity", "dependencies", "optionalDependencies",
  "peerDependencies", "peerDependenciesMeta", "bin", "os", "cpu", "hasInstallScript",
  "dev", "devOptional", "optional", "peer", "inBundle", "link",
]);
const MISSING = Symbol("missing");

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === "object") {
    const result = Object.create(null);
    for (const key of Object.keys(value).sort()) result[key] = stable(value[key]);
    return result;
  }
  return value;
}

function equalJson(left, right) {
  return JSON.stringify(stable(left)) === JSON.stringify(stable(right));
}

function requireBaseline(manifestPath, lockPath, version, tarball, oldIntegrity) {
  const manifest = readJson(manifestPath);
  const lock = readJson(lockPath);
  const entry = lock.packages && lock.packages[LOCK_KEY];
  if (!manifest.dependencies || manifest.dependencies[PACKAGE_NAME] !== version
      || !entry || entry.version !== version || entry.resolved !== tarball
      || entry.integrity !== oldIntegrity) {
    throw new Error("Manifest or inspected Noble lock entry changed; refusing repair.");
  }
  return { manifest, lock, entry };
}

function inspect(manifestPath, lockPath, version, tarball, oldIntegrity) {
  requireBaseline(manifestPath, lockPath, version, tarball, oldIntegrity);
  return "Manifest and stale Noble lock entry match the reviewed baseline.";
}

function removeStaleEntry(lockPath, version, tarball, oldIntegrity) {
  const lock = readJson(lockPath);
  const entry = lock.packages && lock.packages[LOCK_KEY];
  if (!entry || entry.version !== version || entry.resolved !== tarball
      || entry.integrity !== oldIntegrity) {
    throw new Error("The target lock entry changed since inspection; refusing to edit it.");
  }
  delete lock.packages[LOCK_KEY];
  fs.writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`, "utf8");
  return "Removed only the stale @noble/hashes lock entry for npm resolution.";
}

function withoutTarget(lock) {
  const copy = JSON.parse(JSON.stringify(lock));
  if (copy.packages) delete copy.packages[LOCK_KEY];
  return copy;
}

function withoutFields(entry, fields) {
  const copy = JSON.parse(JSON.stringify(entry));
  for (const field of fields) delete copy[field];
  return copy;
}

function childPath(parent, key) {
  return `${parent}[${JSON.stringify(key)}]`;
}

function collectDiffs(before, after, currentPath = "$", output = []) {
  if (output.length >= 100 || Object.is(before, after)) return output;
  const beforeObject = before !== null && typeof before === "object";
  const afterObject = after !== null && typeof after === "object";
  if (!beforeObject || !afterObject || Array.isArray(before) !== Array.isArray(after)) {
    output.push({ path: currentPath, before, after });
    return output;
  }
  if (Array.isArray(before)) {
    const length = Math.max(before.length, after.length);
    for (let index = 0; index < length && output.length < 100; index += 1) {
      collectDiffs(index < before.length ? before[index] : MISSING,
        index < after.length ? after[index] : MISSING, `${currentPath}[${index}]`, output);
    }
    return output;
  }
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
  for (const key of keys) {
    if (output.length >= 100) break;
    const hasBefore = Object.prototype.hasOwnProperty.call(before, key);
    const hasAfter = Object.prototype.hasOwnProperty.call(after, key);
    collectDiffs(hasBefore ? before[key] : MISSING, hasAfter ? after[key] : MISSING,
      childPath(currentPath, key), output);
  }
  return output;
}

function sanitizeValue(value, key = "") {
  if (value === MISSING) return "<missing>";
  if (/(?:token|password|secret|credential|api[_-]?key)/i.test(key)) return "<redacted>";
  if (typeof value === "string") {
    return value
      .replace(/(https?:\/\/)[^/@\s]+@/gi, "$1<redacted>@")
      .replace(/([?&](?:token|password|secret|key|signature)=)[^&\s]+/gi, "$1<redacted>");
  }
  if (Array.isArray(value)) return value.map(item => sanitizeValue(item));
  if (value && typeof value === "object") {
    const sanitized = Object.create(null);
    for (const [childKey, childValue] of Object.entries(value)) {
      sanitized[childKey] = sanitizeValue(childValue, childKey);
    }
    return sanitized;
  }
  return value;
}

function safeDisplay(value, key = "") {
  if (value === MISSING) return "<missing>";
  const compact = JSON.stringify(sanitizeValue(value, key));
  const limit = value && typeof value === "object" ? 360 : 260;
  return compact.length > limit ? `${compact.slice(0, limit - 3)}...` : compact;
}

function formatDiffs(diffs, classify) {
  const lines = diffs.slice(0, 20).map(diff => {
    const field = diff.path.split("[").pop().replace(/\]$/, "").replace(/^"|"$/g, "");
    const label = classify(diff.path, field);
    return `  ${label}: ${diff.path}: ${safeDisplay(diff.before, field)} -> ${safeDisplay(diff.after, field)}`;
  });
  if (diffs.length > lines.length) lines.push(`  ... ${diffs.length - lines.length} additional differences omitted`);
  return lines.join("\n");
}

function normalizeFunding(value) {
  if (typeof value === "string") return { url: value };
  return value;
}

function officialLockMetadata(metadata) {
  const expected = Object.create(null);
  for (const field of APPROVED_METADATA_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(metadata, field)) continue;
    expected[field] = field === "funding" ? normalizeFunding(metadata[field]) : metadata[field];
  }
  return expected;
}

function metadataValueMatches(field, current, metadata) {
  if (!Object.prototype.hasOwnProperty.call(metadata, field)) {
    return !Object.prototype.hasOwnProperty.call(current, field);
  }
  const expected = field === "funding" ? normalizeFunding(metadata[field]) : metadata[field];
  return Object.prototype.hasOwnProperty.call(current, field) && equalJson(current[field], expected);
}

function targetFieldAt(path, entryPrefix) {
  if (!path.startsWith(`${entryPrefix}[`)) return "";
  return path.slice(entryPrefix.length + 1).split("]")[0].replace(/^"|"$/g, "");
}

function verifyOfficialIdentity(metadata, version, tarball, integrity) {
  return metadata.name === PACKAGE_NAME && metadata.version === version
    && metadata.dist && metadata.dist.tarball === tarball && metadata.dist.integrity === integrity;
}

function compare(beforePath, afterPath, metadataPath, version, tarball, oldIntegrity, expectedIntegrity) {
  const before = readJson(beforePath);
  const after = readJson(afterPath);
  const metadata = readJson(metadataPath);
  if (!before.packages || !after.packages || !before.packages[LOCK_KEY]) {
    throw new Error("The expected Noble package entry is missing from a lockfile.");
  }
  if (!verifyOfficialIdentity(metadata, version, tarball, expectedIntegrity)) {
    throw new Error("Registry manifest identity does not match the approved package, tarball URL and SHA-512.");
  }

  const outsideDiffs = collectDiffs(withoutTarget(before), withoutTarget(after));
  if (outsideDiffs.length) {
    throw new Error(`Unexpected changes outside @noble/hashes; these may affect dependency resolution or security:\n${formatDiffs(outsideDiffs, path => {
      const field = path.split("[").pop().replace(/\]$/, "").replace(/^"|"$/g, "");
      return SECURITY_SENSITIVE_FIELDS.has(field)
        ? "REJECTED / security-sensitive unrelated lockfile change"
        : "REJECTED / unrelated lockfile change";
    })}`);
  }

  const oldEntry = before.packages[LOCK_KEY];
  const current = after.packages[LOCK_KEY];
  const requiredIdentity = {
    version,
    resolved: tarball,
    integrity: expectedIntegrity,
  };
  const identityDiffs = collectDiffs(requiredIdentity, current && {
    version: current.version,
    resolved: current.resolved,
    integrity: current.integrity,
  });
  if (!current || oldEntry.version !== version || oldEntry.resolved !== tarball
      || oldEntry.integrity !== oldIntegrity || identityDiffs.length) {
    throw new Error(`Noble version, registry URL or verified SHA-512 differs from the approved identity:\n${formatDiffs(identityDiffs, () => "REJECTED / security-sensitive identity")}`);
  }

  const entryPrefix = `$.packages[${JSON.stringify(LOCK_KEY)}]`;
  const targetDiffs = collectDiffs(withoutFields(oldEntry, ["integrity", ...APPROVED_METADATA_FIELDS]),
    withoutFields(current, ["integrity", ...APPROVED_METADATA_FIELDS]), entryPrefix);
  if (targetDiffs.length) {
    throw new Error(`Unexpected changes to security-sensitive or unapproved Noble lock fields:\n${formatDiffs(targetDiffs, path => {
      const field = targetFieldAt(path, entryPrefix);
      return SECURITY_SENSITIVE_FIELDS.has(field)
        ? "REJECTED / security-sensitive Noble field"
        : "REJECTED / unapproved Noble metadata";
    })}`);
  }

  const approvedChanges = [];
  const metadataDiffs = collectDiffs(withoutFields(oldEntry, ["integrity"]),
    withoutFields(current, ["integrity"]), entryPrefix);
  for (const diff of metadataDiffs) {
    const field = targetFieldAt(diff.path, entryPrefix);
    if (!APPROVED_METADATA_FIELDS.has(field) || !metadataValueMatches(field, current, metadata)) {
      const category = SECURITY_SENSITIVE_FIELDS.has(field)
        ? "REJECTED / security-sensitive"
        : "REJECTED / metadata does not match official registry manifest";
      throw new Error(`Unexpected Noble package-entry difference:\n${formatDiffs([diff], () => category)}`);
    }
    approvedChanges.push(diff);
  }

  // Even unchanged lock metadata must match the package manifest supplied by the official registry.
  const officialMetadata = officialLockMetadata(metadata);
  for (const field of APPROVED_METADATA_FIELDS) {
    if (!metadataValueMatches(field, current, metadata)) {
      const expected = Object.prototype.hasOwnProperty.call(officialMetadata, field)
        ? officialMetadata[field] : MISSING;
      const actual = Object.prototype.hasOwnProperty.call(current, field) ? current[field] : MISSING;
      const diff = collectDiffs(expected, actual, `${entryPrefix}[${JSON.stringify(field)}]`);
      throw new Error(`Generated Noble metadata does not match the official registry manifest:\n${formatDiffs(diff, () => `REJECTED / ${field} metadata mismatch`)}`);
    }
  }

  if (approvedChanges.length) {
    console.log(`Verified official package metadata changes (non-code fields):\n${formatDiffs(approvedChanges, (_path, field) => {
      const topLevel = targetFieldAt(_path, entryPrefix);
      if (topLevel === "funding") return "ACCEPTED / informational funding metadata, exact registry value";
      if (topLevel === "license") return "ACCEPTED / license metadata, exact registry value";
      if (topLevel === "engines") return "ACCEPTED / runtime compatibility metadata, exact registry value";
      return "REJECTED / unapproved";
    })}`);
  } else {
    console.log("No non-integrity Noble package metadata changed.");
  }
  return "Targeted lock comparison passed: verified identity, official metadata and all unrelated lock fields.";
}

function runCli(argv) {
  const [mode, ...args] = argv;
  let message;
  if (mode === "inspect" && args.length === 5) {
    message = inspect(...args);
  } else if (mode === "remove" && args.length === 4) {
    message = removeStaleEntry(...args);
  } else if (mode === "compare" && args.length === 7) {
    message = compare(...args);
  } else {
    throw new Error("Usage: guard.cjs inspect <manifest> <lock> <version> <tarball> <old-integrity> | remove <lock> <version> <tarball> <old-integrity> | compare <before> <after> <metadata> <version> <tarball> <old-integrity> <new-integrity>");
  }
  console.log(message);
}

if (require.main === module) {
  try {
    runCli(process.argv.slice(2));
  } catch (error) {
    // Emit diagnostics on stdout so Windows PowerShell 5.1 can capture them
    // before the enclosing script restores the original lockfile.
    console.log(error instanceof Error ? error.message : "Noble lock guard failed.");
    process.exitCode = 1;
  }
}

module.exports = { compare, inspect, normalizeFunding, removeStaleEntry, stable };
