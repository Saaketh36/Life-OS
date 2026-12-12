[CmdletBinding()]
param(
  [ValidateRange(1,10)][int]$Runs = 3,
  [Parameter(Mandatory = $true)][string]$EvidenceDirectory,
  [string]$Serial,
  [string]$AdbPath = 'C:\Projects\LifeOS\platform-tools\adb.exe'
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'LifeOS.Android.Common.ps1')
Initialize-LifeOSAdb -AdbPath $AdbPath
Assert-LifeOSInstalled -Serial $Serial
$version = Get-LifeOSVersion -Serial $Serial
$launcherComponent = 'com.lifeos.personal/.MainActivity'
$cold = @()
$warm = @()
for ($index = 0; $index -lt $Runs; $index++) {
  [void](Invoke-LifeOSAdb -Serial $Serial -Arguments @('shell','am','force-stop',$script:LifeOSPackageName))
  $watch = [System.Diagnostics.Stopwatch]::StartNew()
  # Explicit component launch works on devices where the launcher activity does
  # not advertise CATEGORY_DEFAULT to `am start`'s implicit intent resolver.
  $lines = @(Invoke-LifeOSAdb -Serial $Serial -Arguments @('shell','am','start','-W','-n',$launcherComponent))
  $watch.Stop()
  if (-not ($lines | Where-Object { [string]$_ -match '^Status:\s*ok\s*$' })) { throw 'Cold startup did not report Status: ok.' }
  Assert-LifeOSForeground -Serial $Serial
  $totalLine = $lines | Where-Object { [string]$_ -match '^TotalTime:\s*\d+' } | Select-Object -First 1
  if ($totalLine -and [string]$totalLine -match '^TotalTime:\s*(\d+)') { $cold += [int]$Matches[1] } else { $cold += [int]$watch.ElapsedMilliseconds }
  Start-Sleep -Milliseconds 500
  $warmWatch = [System.Diagnostics.Stopwatch]::StartNew()
  $warmLines = @(Invoke-LifeOSAdb -Serial $Serial -Arguments @('shell','am','start','-W','-n',$launcherComponent))
  $warmWatch.Stop()
  if (-not ($warmLines | Where-Object { [string]$_ -match '^Status:\s*ok\s*$' })) { throw 'Warm startup did not report Status: ok.' }
  Assert-LifeOSForeground -Serial $Serial
  $warmLine = $warmLines | Where-Object { [string]$_ -match '^TotalTime:\s*\d+' } | Select-Object -First 1
  if ($warmLine -and [string]$warmLine -match '^TotalTime:\s*(\d+)') { $warm += [int]$Matches[1] } else { $warm += [int]$warmWatch.ElapsedMilliseconds }
}
$result = [pscustomobject]@{
  package = $script:LifeOSPackageName
  version = $version.VersionName
  versionCode = $version.VersionCode
  runs = $Runs
  coldActivityLaunchMs = @($cold)
  warmActivityLaunchMs = @($warm)
  timingDefinition = 'am start -W TotalTime when reported; otherwise host command duration; not time-to-interactive'
  appDataCleared = $false
}
Write-Output $result
[void](Write-LifeOSSafeEvidence -Directory $EvidenceDirectory -Name 'startup' -Data $result)
