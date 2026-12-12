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
$allowedStages = @('owner_check','owner_recheck','random_material','passphrase_kdf','passphrase_wrap','recovery_wrap','initialize_rpc','setup_commit_reconciliation','expo_aes_key_import','expo_aes_gcm_encrypt','expo_aes_combined_output')
$allowedPhases = @('started','completed','failed')
# Read only ReactNativeJS from the existing log buffer; never clear logcat and never print raw lines.
$lines = @(Invoke-LifeOSAdb -Serial $Serial -Arguments @('logcat','-d','-v','raw','-s','ReactNativeJS:V'))
$events = @()
foreach ($line in $lines) {
  $text = [string]$line
  if ($text -notmatch '\[vault\]\[setup-timing\]') { continue }
  $stageMatch = [regex]::Match($text,'(?:["'']?stage["'']?)\s*[:=]\s*["'']?(?<value>[a-z_]+)["'']?')
  $phaseMatch = [regex]::Match($text,'(?:["'']?phase["'']?)\s*[:=]\s*["'']?(?<value>[a-z_]+)["'']?')
  if (-not $stageMatch.Success -or -not $phaseMatch.Success) { continue }
  $stage = $stageMatch.Groups['value'].Value
  $phase = $phaseMatch.Groups['value'].Value
  if ($stage -notin $allowedStages -or $phase -notin $allowedPhases) { continue }
  $elapsed = $null
  $elapsedMatch = [regex]::Match($text,'(?:["'']?elapsedMs["'']?)\s*[:=]\s*(\d+)')
  if ($elapsedMatch.Success) {
    $candidate = [long]$elapsedMatch.Groups[1].Value
    if ($candidate -lt 0 -or $candidate -gt 86400000) { continue }
    $elapsed = $candidate
  }
  $events += [pscustomobject]@{ stage = $stage; phase = $phase; elapsedMs = $elapsed }
}
$result = [pscustomobject]@{
  package = $script:LifeOSPackageName
  eventCount = $events.Count
  events = @($events)
  rawLogsRetained = $false
  logBufferCleared = $false
}
Write-Output $result
[void](Write-LifeOSSafeEvidence -Directory $EvidenceDirectory -Name 'vault-timing' -Data $result)
