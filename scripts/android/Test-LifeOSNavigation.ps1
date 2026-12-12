[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$EvidenceDirectory,
  [string]$Serial,
  [string]$AdbPath = 'C:\Projects\LifeOS\platform-tools\adb.exe'
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'LifeOS.Android.Common.ps1')
function Test-NodeSelected {
  param($Node)
  $current = $Node
  while ($current -is [System.Xml.XmlElement]) {
    if ($current.GetAttribute('selected') -ceq 'true' -or $current.GetAttribute('checked') -ceq 'true') { return $true }
    $current = $current.ParentNode
  }
  return $false
}
Initialize-LifeOSAdb -AdbPath $AdbPath
Assert-LifeOSForeground -Serial $Serial
$version = Get-LifeOSVersion -Serial $Serial
$checks = @()
$destinations = @(
  [pscustomobject]@{ Name = 'Dashboard'; Labels = @('Home','Dashboard') },
  [pscustomobject]@{ Name = 'Finance'; Labels = @('Finance') },
  [pscustomobject]@{ Name = 'Vault'; Labels = @('Vault') }
)
foreach ($destination in $destinations) {
  $document = Get-LifeOSUiDocument -Serial $Serial
  $allNodes = @($document.SelectNodes('//node'))
  $candidate = $null
  $foundLabel = $null
  foreach ($label in $destination.Labels) {
    $candidate = $allNodes | Where-Object { $_.GetAttribute('text') -ceq $label -or $_.GetAttribute('content-desc') -ceq $label } | Select-Object -First 1
    if ($candidate) { $foundLabel = $label; break }
  }
  if (-not $candidate) {
    $checks += [pscustomobject]@{ destination = $destination.Name; passed = $false; reason = 'Allowlisted navigation label not visible' }
    break
  }
  $clickable = $candidate
  while ($clickable -is [System.Xml.XmlElement] -and ($clickable.GetAttribute('clickable') -cne 'true' -or -not $clickable.GetAttribute('bounds'))) { $clickable = $clickable.ParentNode }
  if (-not ($clickable -is [System.Xml.XmlElement]) -or [string]$clickable.GetAttribute('bounds') -notmatch '^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$') {
    $checks += [pscustomobject]@{ destination = $destination.Name; passed = $false; reason = 'No accessible clickable navigation bounds' }
    break
  }
  $left = [int]$Matches[1]; $top = [int]$Matches[2]; $right = [int]$Matches[3]; $bottom = [int]$Matches[4]
  $x = [int](($left + $right) / 2); $y = [int](($top + $bottom) / 2)
  Assert-LifeOSForeground -Serial $Serial
  [void](Invoke-LifeOSAdb -Serial $Serial -Arguments @('shell','input','tap',[string]$x,[string]$y))
  Start-Sleep -Milliseconds 700
  Assert-LifeOSForeground -Serial $Serial
  $afterDocument = Get-LifeOSUiDocument -Serial $Serial
  $afterNode = $afterDocument.SelectNodes('//node') | Where-Object { $_.GetAttribute('text') -ceq $foundLabel -or $_.GetAttribute('content-desc') -ceq $foundLabel } | Select-Object -First 1
  $selected = $false
  if ($afterNode) { $selected = Test-NodeSelected -Node $afterNode }
  $passed = [bool]($afterNode -and $selected)
  $reason = if (-not $afterNode) { 'Expected route label not visible after tap' } elseif (-not $selected) { 'Selected-tab state unavailable or not selected; failing closed' } else { 'Allowlisted tab reports selected state' }
  $checks += [pscustomobject]@{ destination = $destination.Name; passed = $passed; reason = $reason }
  if (-not $passed) { break }
}
$result = [pscustomobject]@{
  package = $script:LifeOSPackageName
  version = $version.VersionName
  navigationChecks = @($checks)
  onlyAllowlistedTabsTapped = $true
  coordinateFallbackUsed = $false
}
Write-Output $result
[void](Write-LifeOSSafeEvidence -Directory $EvidenceDirectory -Name 'navigation' -Data $result)
if (@($checks | Where-Object { -not $_.passed }).Count -gt 0 -or $checks.Count -ne 3) { throw 'Navigation checks did not complete; sanitized evidence was saved.' }
