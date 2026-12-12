[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"
$clientRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Push-Location $clientRoot

$registry = "https://registry.npmjs.org/"
$packageName = "@noble/hashes"
$packageVersion = "2.4.0"
$packagePath = "node_modules/@noble/hashes"
$expectedTarball = "https://registry.npmjs.org/@noble/hashes/-/hashes-2.4.0.tgz"
$expectedIntegrity = "sha512-X5XaVWZIBCT7HHZGm5I7ZQXDwLG+bGXuSrMQAW+7Zvl87h1kmc1ZB1VSRJcpUfoUrGQp4Fkoxm5kZ+Ms+aW+eA=="
$reportedOldIntegrity = "sha512-+oL3HPFRIZ1St2K50lWCXiioIgSoxzz7R1J3uF6neO2yl1sgmpgY6XXJH4BdpoDkMWznQTeYF6oWNDZLCdQ4eQ=="
$lockPath = Join-Path $clientRoot "package-lock.json"
$manifestPath = Join-Path $clientRoot "package.json"
$guardPath = Join-Path $PSScriptRoot "repair-noble-lock-guard.cjs"
$manifestHash = (Get-FileHash -LiteralPath $manifestPath -Algorithm SHA256).Hash
$lockHash = (Get-FileHash -LiteralPath $lockPath -Algorithm SHA256).Hash
$backupPath = Join-Path $env:TEMP ("lifeos-package-lock-before-noble-" + [guid]::NewGuid().ToString("N") + ".json")
$manifestBackupPath = Join-Path $env:TEMP ("lifeos-package-before-noble-" + [guid]::NewGuid().ToString("N") + ".json")
$resolvedLockPath = Join-Path $env:TEMP ("lifeos-package-lock-resolved-noble-" + [guid]::NewGuid().ToString("N") + ".json")
$metadataPath = Join-Path $env:TEMP ("lifeos-noble-registry-metadata-" + [guid]::NewGuid().ToString("N") + ".json")
$repairSucceeded = $false
$backupCreated = $false

function Invoke-LockGuard {
  param(
    [Parameter(Mandatory = $true)][string]$Mode,
    [Parameter(Mandatory = $true)][string[]]$GuardArguments
  )

  & node $guardPath $Mode @GuardArguments
  if ($LASTEXITCODE -ne 0) {
    throw "The Noble lockfile guard rejected the operation ($Mode)."
  }
}

try {
  if (-not (Test-Path -LiteralPath $guardPath -PathType Leaf)) {
    throw "The local lockfile guard is missing; refusing repair."
  }
  Copy-Item -LiteralPath $lockPath -Destination $backupPath
  Copy-Item -LiteralPath $manifestPath -Destination $manifestBackupPath
  $backupCreated = $true

  # Node's JSON parser preserves npm lockfile keys such as packages[""];
  # Windows PowerShell 5.1 ConvertFrom-Json cannot represent that key.
  Invoke-LockGuard -Mode "inspect" -GuardArguments @(
    $manifestPath, $lockPath, $packageVersion, $expectedTarball, $reportedOldIntegrity
  )

  $metadataText = & npm view "$packageName@$packageVersion" --json --registry=$registry --prefer-online --fetch-retries=0
  if ($LASTEXITCODE -ne 0) {
    throw "Official npm metadata request failed; dependency manifests were not changed."
  }
  $metadataJson = $metadataText -join "`n"
  $metadata = $metadataJson | ConvertFrom-Json
  if (
    $metadata.name -ne $packageName -or
    $metadata.version -ne $packageVersion -or
    $metadata.dist.tarball -ne $expectedTarball -or
    $metadata.dist.integrity -ne $expectedIntegrity
  ) {
    throw "Official registry metadata differs from the owner-verified tarball identity; refusing repair."
  }
  [System.IO.File]::WriteAllText($metadataPath, $metadataJson, [System.Text.UTF8Encoding]::new($false))
  $signatureCount = @($metadata.dist.signatures).Count
  Write-Output "Official registry metadata matches the owner-verified tarball; signature metadata entries: $signatureCount"

  Invoke-LockGuard -Mode "remove" -GuardArguments @(
    $lockPath, $packageVersion, $expectedTarball, $reportedOldIntegrity
  )

  & npm install --package-lock-only --ignore-scripts --no-audit --no-fund --save-exact "$packageName@$packageVersion" --registry=$registry --prefer-online
  if ($LASTEXITCODE -ne 0) {
    throw "npm package-lock resolution failed; the original dependency manifests will be restored."
  }

  Invoke-LockGuard -Mode "compare" -GuardArguments @(
    $backupPath, $lockPath, $metadataPath, $packageVersion, $expectedTarball, $reportedOldIntegrity, $expectedIntegrity
  )
  Copy-Item -LiteralPath $lockPath -Destination $resolvedLockPath

  $nodeModulesPath = (Resolve-Path -LiteralPath (Join-Path $clientRoot "node_modules")).Path.TrimEnd("\")
  $targetPath = Join-Path $nodeModulesPath "@noble\hashes"
  if (Test-Path -LiteralPath $targetPath) {
    $resolvedTarget = (Resolve-Path -LiteralPath $targetPath).Path.TrimEnd("\")
    $expectedTarget = [System.IO.Path]::GetFullPath($targetPath).TrimEnd("\")
    if ($resolvedTarget -ine $expectedTarget -or -not $resolvedTarget.StartsWith($nodeModulesPath + "\", [System.StringComparison]::OrdinalIgnoreCase)) {
      throw "The incomplete install path is redirected or outside node_modules; refusing removal."
    }
    Remove-Item -LiteralPath $resolvedTarget -Recurse -Force
    Write-Output "Removed only $packagePath."
  } else {
    Write-Output "$packagePath is absent; nothing was removed."
  }

  & npm install --ignore-scripts --no-audit --no-fund --save-exact "$packageName@$packageVersion" --registry=$registry --prefer-online
  if ($LASTEXITCODE -ne 0) {
    throw "Targeted npm package installation failed; the original dependency manifests will be restored."
  }
  if ((Get-FileHash -LiteralPath $manifestPath -Algorithm SHA256).Hash -ne $manifestHash) {
    throw "package.json changed unexpectedly; the original dependency manifests will be restored."
  }

  $packageInfoPath = Join-Path $targetPath "package.json"
  if (-not (Test-Path -LiteralPath $packageInfoPath -PathType Leaf)) {
    throw "Package installation did not create the expected package directory; dependency manifests will be restored."
  }
  $installed = Get-Content -LiteralPath $packageInfoPath -Raw | ConvertFrom-Json
  if ($installed.version -ne $packageVersion) {
    throw "Installed @noble/hashes version is not 2.4.0; dependency manifests will be restored."
  }

  Invoke-LockGuard -Mode "compare" -GuardArguments @(
    $backupPath, $lockPath, $metadataPath, $packageVersion, $expectedTarball, $reportedOldIntegrity, $expectedIntegrity
  )
  $repairSucceeded = $true
  Write-Output "Installed @noble/hashes@$packageVersion; package.json is unchanged."
  Write-Output "Original package-lock backup: $backupPath"
  Write-Output "Original package.json backup: $manifestBackupPath"
  Write-Output "Next run: npm audit signatures --registry=$registry"
}
catch {
  if ($backupCreated -and -not $repairSucceeded) {
    if ((Get-FileHash -LiteralPath $lockPath -Algorithm SHA256).Hash -ne $lockHash) {
      Copy-Item -LiteralPath $backupPath -Destination $lockPath -Force
      Write-Output "Restored the original package-lock.json."
    }
    if ((Get-FileHash -LiteralPath $manifestPath -Algorithm SHA256).Hash -ne $manifestHash) {
      Copy-Item -LiteralPath $manifestBackupPath -Destination $manifestPath -Force
      Write-Output "Restored the original package.json."
    }
  }
  throw
}
finally {
  if (Test-Path -LiteralPath $resolvedLockPath) {
    Remove-Item -LiteralPath $resolvedLockPath -Force
  }
  if (Test-Path -LiteralPath $metadataPath) {
    Remove-Item -LiteralPath $metadataPath -Force
  }
  Pop-Location
}
