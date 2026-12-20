import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const client = resolve(import.meta.dirname, "..");
const dir = mkdtempSync(join(tmpdir(), "lifeos-prebuild-"));
const modules = join(dir, "node_modules");
let linked = false;
try {
  for (const file of [
    "package.json",
    "package-lock.json",
    "app.json",
    "app.config.ts",
    "tsconfig.json",
  ]) {
    copyFileSync(join(client, file), join(dir, file));
  }
  cpSync(join(client, "modules"), join(dir, "modules"), { recursive: true });
  symlinkSync(join(client, "node_modules"), modules, process.platform === "win32" ? "junction" : "dir");
  linked = true;
  const args = [];
  if (process.platform === "win32") {
    // SDK 58's Android package refactor passes absolute Windows globs to tinyglobby.
    // Normalize these only in the temporary prebuild child process.
    const shim = join(dir, "paths.cjs");
    writeFileSync(
      shim,
      String.raw`
    const tiny=require("tinyglobby"), original=tiny.globSync;
    tiny.globSync=(pattern,options)=>{
      if(typeof pattern==="string" && /^[A-Za-z]:/.test(pattern)) pattern=pattern.replaceAll("\\","/");
      return original(pattern,options);
    };
  `,
    );
    args.push("--require", shim);
  }
  execFileSync(
    process.execPath,
    [...args, "node_modules/expo/bin/cli", "prebuild", "--platform", "android", "--no-install"],
    {
      cwd: dir,
      timeout: 90000,
      stdio: "inherit",
      env: { ...process.env, CI: "1", EXPO_OFFLINE: "1", EXPO_NO_TELEMETRY: "1" },
    },
  );
  const resolved = JSON.parse(
    execFileSync(
      process.execPath,
      [
        "node_modules/expo-modules-autolinking/bin/expo-modules-autolinking",
        "resolve",
        "--platform",
        "android",
        "--json",
      ],
      { cwd: dir, encoding: "utf8", timeout: 60000 },
    ),
  );
  const projects = resolved.modules.flatMap((entry) => entry.projects ?? []);
  assert.ok(
    projects.some((project) =>
      project.modules?.some((entry) => entry.classifier === "com.lifeos.vault.VaultKdfModule"),
    ),
    "Missing Android Vault KDF module",
  );
  const read = (file) => readFileSync(join(dir, "android", file), "utf8");
  const manifest = read("app/src/main/AndroidManifest.xml");
  assert.match(manifest, /android:allowBackup="false"/);
  assert.match(manifest, /android:dataExtractionRules="@xml\/secure_store_data_extraction_rules"/);
  assert.match(manifest, /android:fullBackupContent="@xml\/secure_store_backup_rules"/);
  assert.match(read("gradle.properties"), /^expo\.sqlite\.useSQLCipher=true\s*$/m);
  for (const file of ["MainActivity", "MainApplication"]) {
    assert.match(
      read("app/src/main/java/com/lifeos/personal/" + file + ".kt"),
      /^package com\.lifeos\.personal\s*$/m,
    );
  }
  console.log(
    "Android prebuild verified package, backup rules, Vault KDF linkage and SQLCipher configuration.",
  );
} finally {
  if (linked) unlinkSync(modules);
  rmSync(dir, { recursive: true, force: true });
}
