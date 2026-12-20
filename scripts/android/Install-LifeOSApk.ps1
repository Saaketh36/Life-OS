[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$ApkPath,
  [Parameter(Mandatory = $true)][string]$EvidenceDirectory,
  [string]$Serial,
  [string]$AdbPath = 'C:\Projects\LifeOS\platform-tools\adb.exe'
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'LifeOS.Android.Common.ps1')
Initialize-LifeOSAdb -AdbPath $AdbPath
$resolvedApk = (Resolve-Path -LiteralPath $ApkPath -ErrorAction Stop).Path
$aaptPath = $null
$aaptCommand = Get-Command aapt.exe -ErrorAction SilentlyContinue
if ($aaptCommand) { $aaptPath = $aaptCommand.Source }
if (-not $aaptPath) {
  $sdkRoots = @($env:ANDROID_SDK_ROOT,$env:ANDROID_HOME,(Join-Path $env:LOCALAPPDATA 'Android\Sdk')) | Where-Object { $_ }
  foreach ($sdkRoot in $sdkRoots) {
    $buildTools = Join-Path $sdkRoot 'build-tools'
    if (Test-Path -LiteralPath $buildTools -PathType Container) {
      $candidate = Get-ChildItem -LiteralPath $buildTools -Directory | Sort-Object Name -Descending | ForEach-Object { Join-Path $_.FullName 'aapt.exe' } | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
      if ($candidate) { $aaptPath = $candidate; break }
    }
  }
}
if (-not $aaptPath) { throw 'Android SDK aapt.exe is unavailable; refusing APK installation without package identity verification.' }
$badging = @(& $aaptPath dump badging $resolvedApk 2>$null)
if ($LASTEXITCODE -ne 0) { throw 'aapt could not read this APK; no install was attempted.' }
$packageLine = $badging | Where-Object { [string]$_ -match "^package:\s+name='([^']+)'" } | Select-Object -First 1
if (-not $packageLine -or [string]$packageLine -notmatch "^package:\s+name='com\.lifeos\.personal'") { throw 'APK identity is not com.lifeos.personal; no install was attempted.' }
$Serial = Resolve-LifeOSDevice -Serial $Serial
$before = Get-LifeOSVersion -Serial $Serial
$apkHash = (Get-FileHash -LiteralPath $resolvedApk -Algorithm SHA256).Hash.ToUpperInvariant()
[void](Invoke-LifeOSAdb -Serial $Serial -Arguments @('install','-r',$resolvedApk))
$after = Get-LifeOSVersion -Serial $Serial
$installedHash = Get-LifeOSInstalledApkHash -Serial $Serial
if ($installedHash -cne $apkHash) { throw 'The installed APK differs from the selected file. Stop device testing.' }
$result = [pscustomobject]@{
  package = $after.Package
  previousVersion = $before.VersionName
  installedVersion = $after.VersionName
  installedVersionCode = $after.VersionCode
  apkSha256 = $apkHash
  installedApkVerified = $true
  installMode = 'in-place update (-r)'
  applicationDataCleared = $false
}
Write-Output $result
[void](Write-LifeOSSafeEvidence -Directory $EvidenceDirectory -Name 'install' -Data $result)
