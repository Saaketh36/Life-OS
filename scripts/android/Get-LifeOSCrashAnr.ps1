[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$EvidenceDirectory,
  [string]$Serial,
  [string]$AdbPath = 'C:\Projects\LifeOS\platform-tools\adb.exe'
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'LifeOS.Android.Common.ps1')
Initialize-LifeOSAdb -AdbPath $AdbPath
Assert-LifeOSInstalled -Serial $Serial
$version = Get-LifeOSVersion -Serial $Serial
$lines = @(Invoke-LifeOSAdb -Serial $Serial -Arguments @('shell','dumpsys','activity','exit-info',$script:LifeOSPackageName))
$codes = @()
$hasNoExitMessage = $false
foreach ($line in $lines) {
  $lineText = [string]$line
  if ($lineText -match '(?i)no (historical )?(process )?exit (reason|info|records)') { $hasNoExitMessage = $true }
  foreach ($match in [regex]::Matches($lineText,'(?i)\breason\s*[=:]\s*(\d+)')) { $codes += [int]$match.Groups[1].Value }
}
$parseStatus = if ($codes.Count -gt 0) { 'parsed' } elseif ($hasNoExitMessage) { 'no package exit records reported' } else { 'output format unrecognized or empty; counts unavailable' }
$countsAvailable = $parseStatus -ne 'output format unrecognized or empty; counts unavailable'
$crashes = if (-not $countsAvailable) { $null } else { @($codes | Where-Object { $_ -eq 4 -or $_ -eq 5 }).Count }
$anrs = if (-not $countsAvailable) { $null } else { @($codes | Where-Object { $_ -eq 6 }).Count }
$reasonCounts = if (-not $countsAvailable) { $null } else { [pscustomobject]@{ crash = @($codes | Where-Object { $_ -eq 4 }).Count; nativeCrash = @($codes | Where-Object { $_ -eq 5 }).Count; anr = @($codes | Where-Object { $_ -eq 6 }).Count } }
$result = [pscustomobject]@{
  package = $script:LifeOSPackageName
  version = $version.VersionName
  applicationExitRecords = if ($countsAvailable) { $codes.Count } else { $null }
  crashExitRecords = $crashes
  anrExitRecords = $anrs
  parseStatus = $parseStatus
  reasonCounts = $reasonCounts
  source = 'package-scoped Android ApplicationExitInfo history; counts are not a live ANR monitor'
}
Write-Output $result
[void](Write-LifeOSSafeEvidence -Directory $EvidenceDirectory -Name 'crash-anr' -Data $result)
