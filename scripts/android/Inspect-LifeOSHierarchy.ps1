[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$EvidenceDirectory,
  [string]$Serial,
  [string]$AdbPath = 'C:\Projects\LifeOS\platform-tools\adb.exe'
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'LifeOS.Android.Common.ps1')
Initialize-LifeOSAdb -AdbPath $AdbPath
Assert-LifeOSForeground -Serial $Serial
$version = Get-LifeOSVersion -Serial $Serial
$document = Get-LifeOSUiDocument -Serial $Serial
$nodes = @($document.SelectNodes('//node'))
$allowedLabels = @('Home','Dashboard','Finance','Vault','Settings')
$counts = [ordered]@{}
foreach ($label in $allowedLabels) {
  $counts[$label] = @($nodes | Where-Object { $_.GetAttribute('text') -ceq $label -or $_.GetAttribute('content-desc') -ceq $label }).Count
}
$result = [pscustomobject]@{
  package = $script:LifeOSPackageName
  version = $version.VersionName
  hierarchyNodeCount = $nodes.Count
  allowlistedStaticLabelCounts = [pscustomobject]$counts
  rawHierarchyRetained = $false
}
Write-Output $result
[void](Write-LifeOSSafeEvidence -Directory $EvidenceDirectory -Name 'hierarchy' -Data $result)
