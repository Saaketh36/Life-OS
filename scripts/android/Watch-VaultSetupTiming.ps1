[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$EvidenceDirectory,
  [ValidateRange(30,600)][int]$WatchSeconds = 300,
  [string]$Serial,
  [string]$AdbPath = 'C:\Projects\LifeOS\platform-tools\adb.exe'
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'LifeOS.Android.Common.ps1')
Initialize-LifeOSAdb -AdbPath $AdbPath
Assert-LifeOSInstalled -Serial $Serial
$device = Resolve-LifeOSDevice -Serial $Serial

$allowedStages = @('owner_check','owner_recheck','random_material','passphrase_kdf','passphrase_wrap','recovery_wrap','initialize_rpc','setup_commit_reconciliation','expo_aes_key_import','expo_aes_gcm_encrypt','expo_aes_combined_output')
$allowedPhases = @('started','completed','failed')
$events = New-Object 'System.Collections.Generic.List[object]'
$startInfo = New-Object System.Diagnostics.ProcessStartInfo
$startInfo.FileName = $script:LifeOSAdbPath
$startInfo.Arguments = "-s $device logcat -v raw -s ReactNativeJS:V"
$startInfo.UseShellExecute = $false
$startInfo.CreateNoWindow = $true
$startInfo.RedirectStandardOutput = $true
$startInfo.RedirectStandardError = $true
$process = New-Object System.Diagnostics.Process
$process.StartInfo = $startInfo
$null = $process.Start()
$stderrTask = $process.StandardError.ReadToEndAsync()
$lineTask = $process.StandardOutput.ReadLineAsync()
$watch = [System.Diagnostics.Stopwatch]::StartNew()
$streamEnded = $false
Write-Output "Sanitized Vault setup timing collector armed for up to $WatchSeconds seconds."
try {
  while ($watch.Elapsed.TotalSeconds -lt $WatchSeconds -and -not $streamEnded) {
    if (-not $lineTask.IsCompleted) {
      Start-Sleep -Milliseconds 100
      continue
    }
    $line = $lineTask.GetAwaiter().GetResult()
    if ($null -eq $line) { $streamEnded = $true; break }
    $lineTask = $process.StandardOutput.ReadLineAsync()
    if ($line -notmatch '\[vault\]\[setup-timing\]') { continue }
    $stageMatch = [regex]::Match($line,'(?:["'']?stage["'']?)\s*[:=]\s*["'']?(?<value>[a-z_]+)["'']?')
    $phaseMatch = [regex]::Match($line,'(?:["'']?phase["'']?)\s*[:=]\s*["'']?(?<value>[a-z_]+)["'']?')
    if (-not $stageMatch.Success -or -not $phaseMatch.Success) { continue }
    $stage = $stageMatch.Groups['value'].Value
    $phase = $phaseMatch.Groups['value'].Value
    if ($stage -notin $allowedStages -or $phase -notin $allowedPhases) { continue }
    $elapsed = $null
    $elapsedMatch = [regex]::Match($line,'(?:["'']?elapsedMs["'']?)\s*[:=]\s*(\d+)')
    if ($elapsedMatch.Success) {
      $candidate = [long]$elapsedMatch.Groups[1].Value
      if ($candidate -lt 0 -or $candidate -gt 86400000) { continue }
      $elapsed = $candidate
    }
    $event = [pscustomobject]@{ stage = $stage; phase = $phase; elapsedMs = $elapsed }
    $events.Add($event)
    if ($null -eq $elapsed) { Write-Output ("Vault setup stage: {0} {1}" -f $stage,$phase) }
    else { Write-Output ("Vault setup stage: {0} {1} ({2} ms)" -f $stage,$phase,$elapsed) }
  }
} finally {
  $watch.Stop()
  if (-not $process.HasExited) { try { $process.Kill() } catch { } }
  try { $process.WaitForExit(3000) | Out-Null } catch { }
  $result = [pscustomobject]@{
    package = $script:LifeOSPackageName
    eventCount = $events.Count
    events = @($events.ToArray())
    watchDurationMs = [long]$watch.ElapsedMilliseconds
    rawLogsRetained = $false
    logBufferCleared = $false
  }
  [void](Write-LifeOSSafeEvidence -Directory $EvidenceDirectory -Name 'vault-timing' -Data $result)
  $process.Dispose()
}
