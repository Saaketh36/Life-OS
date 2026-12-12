$ErrorActionPreference = "Stop"

if ($PSVersionTable.PSVersion.Major -ne 5) {
  throw "Run this fixture using Windows PowerShell 5.1. Current version: $($PSVersionTable.PSVersion)"
}

$clientSource = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$scriptSource = Join-Path $clientSource "scripts\repair-noble-lock.ps1"
$guardSource = Join-Path $clientSource "scripts\repair-noble-lock-guard.cjs"
$tempRoot = Join-Path $env:TEMP ("lifeos-noble-ps51-fixture-" + [guid]::NewGuid().ToString("N"))
$originalPath = $env:PATH
$originalTemp = $env:TEMP
$originalMode = $env:LIFEOS_FIXTURE_NPM_MODE
$encoding = [System.Text.UTF8Encoding]::new($false)
$version = "2.4.0"
$tarball = "https://registry.npmjs.org/@noble/hashes/-/hashes-2.4.0.tgz"
$oldIntegrity = "sha512-+oL3HPFRIZ1St2K50lWCXiioIgSoxzz7R1J3uF6neO2yl1sgmpgY6XXJH4BdpoDkMWznQTeYF6oWNDZLCdQ4eQ=="
$newIntegrity = "sha512-X5XaVWZIBCT7HHZGm5I7ZQXDwLG+bGXuSrMQAW+7Zvl87h1kmc1ZB1VSRJcpUfoUrGQp4Fkoxm5kZ+Ms+aW+eA=="

$fakeNpmSource = @'
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const args = process.argv.slice(2);
const registry = "https://registry.npmjs.org/@noble/hashes/-/hashes-2.4.0.tgz";
const integrity = "sha512-X5XaVWZIBCT7HHZGm5I7ZQXDwLG+bGXuSrMQAW+7Zvl87h1kmc1ZB1VSRJcpUfoUrGQp4Fkoxm5kZ+Ms+aW+eA==";
if (args[0] === "view") {
  process.stdout.write(JSON.stringify({
    name: "@noble/hashes",
    version: "2.4.0",
    license: "MIT",
    engines: { node: ">= 20.19.0" },
    funding: "https://paulmillr.com/funding/",
    dist: { tarball: registry, integrity, signatures: [{ keyid: "fixture" }] },
  }));
} else if (args[0] === "install" && args.includes("--package-lock-only")) {
  if (process.env.LIFEOS_FIXTURE_NPM_MODE === "fail-lock-resolution") {
    process.exitCode = 19;
  } else {
    const file = path.join(process.cwd(), "package-lock.json");
    const lock = JSON.parse(fs.readFileSync(file, "utf8"));
    lock.packages["node_modules/@noble/hashes"] = {
      version: "2.4.0",
      resolved: registry,
      integrity,
      license: "MIT",
      engines: { node: ">= 20.19.0" },
      funding: { url: "https://paulmillr.com/funding/" },
    };
    fs.writeFileSync(file, `${JSON.stringify(lock, null, 2)}\n`, "utf8");
  }
} else if (args[0] === "install") {
  const directory = path.join(process.cwd(), "node_modules", "@noble", "hashes");
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, "package.json"), JSON.stringify({ name: "@noble/hashes", version: "2.4.0" }), "utf8");
} else {
  process.stderr.write("Unexpected fake npm invocation.\n");
  process.exitCode = 20;
}
'@

$fakeNpmCmd = @'
@echo off
node "%~dp0fake-npm.cjs" %*
exit /b %errorlevel%
'@

$fixtureLock = @'
{
  "name": "lifeos-fixture",
  "lockfileVersion": 3,
  "packages": {
    "": {
      "name": "lifeos-fixture",
      "version": "0.1.0",
      "dependencies": { "@noble/hashes": "2.4.0" }
    },
    "node_modules/@noble/hashes": {
      "version": "2.4.0",
      "resolved": "https://registry.npmjs.org/@noble/hashes/-/hashes-2.4.0.tgz",
      "integrity": "sha512-+oL3HPFRIZ1St2K50lWCXiioIgSoxzz7R1J3uF6neO2yl1sgmpgY6XXJH4BdpoDkMWznQTeYF6oWNDZLCdQ4eQ==",
      "license": "MIT",
      "engines": { "node": "^20.19.0 || >=22.12.0" }
    },
    "node_modules/keep-me": { "version": "1.2.3", "integrity": "sha512-keep" }
  }
}
'@

function New-FixtureCase {
  param([string]$Name)
  $caseRoot = Join-Path $tempRoot $Name
  $scriptsDirectory = Join-Path $caseRoot "client\scripts"
  $testsDirectory = Join-Path $caseRoot "client\scripts\tests"
  $toolsDirectory = Join-Path $caseRoot "tools"
  $clientDirectory = Join-Path $caseRoot "client"
  New-Item -ItemType Directory -Force -Path $scriptsDirectory,$testsDirectory,$toolsDirectory,(Join-Path $clientDirectory "node_modules") | Out-Null
  Copy-Item -LiteralPath $scriptSource -Destination (Join-Path $scriptsDirectory "repair-noble-lock.ps1")
  Copy-Item -LiteralPath $guardSource -Destination (Join-Path $scriptsDirectory "repair-noble-lock-guard.cjs")
  [System.IO.File]::WriteAllText((Join-Path $toolsDirectory "fake-npm.cjs"), $fakeNpmSource, $encoding)
  [System.IO.File]::WriteAllText((Join-Path $toolsDirectory "npm.cmd"), $fakeNpmCmd, $encoding)
  $manifest = '{"name":"lifeos-fixture","version":"0.1.0","dependencies":{"@noble/hashes":"2.4.0"}}' + "`n"
  [System.IO.File]::WriteAllText((Join-Path $clientDirectory "package.json"), $manifest, $encoding)
  [System.IO.File]::WriteAllText((Join-Path $clientDirectory "package-lock.json"), $fixtureLock, $encoding)
  Copy-Item -LiteralPath (Join-Path $clientDirectory "package-lock.json") -Destination (Join-Path $caseRoot "baseline-lock.json")
  Copy-Item -LiteralPath (Join-Path $clientDirectory "package.json") -Destination (Join-Path $caseRoot "baseline-package.json")
  return @{ Root = $caseRoot; Client = $clientDirectory; Tools = $toolsDirectory; Script = (Join-Path $scriptsDirectory "repair-noble-lock.ps1") }
}

try {
  New-Item -ItemType Directory -Force -Path $tempRoot | Out-Null
  $env:TEMP = $tempRoot

  $successCase = New-FixtureCase -Name "success"
  $env:PATH = $successCase.Tools + ";" + $originalPath
  $env:LIFEOS_FIXTURE_NPM_MODE = "success"
  $savedErrorActionPreference = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  $successOutput = & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $successCase.Script 2>&1
  $successExitCode = $LASTEXITCODE
  $ErrorActionPreference = $savedErrorActionPreference
  if ($successExitCode -ne 0) {
    throw "Windows PowerShell 5.1 fixture success path failed: $($successOutput | Out-String)"
  }
  $guard = Join-Path $successCase.Client "scripts\repair-noble-lock-guard.cjs"
  $metadata = '{"name":"@noble/hashes","version":"2.4.0","license":"MIT","engines":{"node":">= 20.19.0"},"funding":"https://paulmillr.com/funding/","dist":{"tarball":"https://registry.npmjs.org/@noble/hashes/-/hashes-2.4.0.tgz","integrity":"sha512-X5XaVWZIBCT7HHZGm5I7ZQXDwLG+bGXuSrMQAW+7Zvl87h1kmc1ZB1VSRJcpUfoUrGQp4Fkoxm5kZ+Ms+aW+eA=="}}'
  $metadataPath = Join-Path $successCase.Root "registry-package.json"
  [System.IO.File]::WriteAllText($metadataPath, $metadata, $encoding)
  & node $guard compare (Join-Path $successCase.Root "baseline-lock.json") (Join-Path $successCase.Client "package-lock.json") $metadataPath $version $tarball $oldIntegrity $newIntegrity
  if ($LASTEXITCODE -ne 0) { throw "The simulated successful repair changed unexpected lock data." }
  if ((Get-FileHash (Join-Path $successCase.Root "baseline-package.json") -Algorithm SHA256).Hash -ne (Get-FileHash (Join-Path $successCase.Client "package.json") -Algorithm SHA256).Hash) {
    throw "The successful fixture changed package.json."
  }
  if (-not (Test-Path -LiteralPath (Join-Path $successCase.Client "node_modules\@noble\hashes\package.json") -PathType Leaf)) {
    throw "The successful fixture did not install the expected scoped package path."
  }
  Write-Output "Windows PowerShell 5.1 mocked success flow: PASS"

  $failureCase = New-FixtureCase -Name "failure"
  $env:PATH = $failureCase.Tools + ";" + $originalPath
  $env:LIFEOS_FIXTURE_NPM_MODE = "fail-lock-resolution"
  $savedErrorActionPreference = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  $failureOutput = & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $failureCase.Script 2>&1
  $failureExitCode = $LASTEXITCODE
  $ErrorActionPreference = $savedErrorActionPreference
  if ($failureExitCode -eq 0) { throw "The simulated npm failure unexpectedly succeeded." }
  if ((Get-FileHash (Join-Path $failureCase.Root "baseline-lock.json") -Algorithm SHA256).Hash -ne (Get-FileHash (Join-Path $failureCase.Client "package-lock.json") -Algorithm SHA256).Hash) {
    throw "The failed fixture did not restore package-lock.json byte-for-byte."
  }
  if ((Get-FileHash (Join-Path $failureCase.Root "baseline-package.json") -Algorithm SHA256).Hash -ne (Get-FileHash (Join-Path $failureCase.Client "package.json") -Algorithm SHA256).Hash) {
    throw "The failed fixture changed package.json."
  }
  Write-Output "Windows PowerShell 5.1 failed-attempt manifest rollback: PASS"
}
finally {
  $env:PATH = $originalPath
  $env:TEMP = $originalTemp
  $env:LIFEOS_FIXTURE_NPM_MODE = $originalMode
  if (Test-Path -LiteralPath $tempRoot) { Remove-Item -LiteralPath $tempRoot -Recurse -Force }
}
