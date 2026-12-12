[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$EvidenceDirectory,
  [Parameter(Mandatory = $true)][string]$OutputPath,
  [Parameter(Mandatory = $true)][string]$DeviceModel,
  [Parameter(Mandatory = $true)][string]$AndroidVersion
)
$ErrorActionPreference = 'Stop'
function Read-SafeEvidence {
  param([string]$Name)
  $path = Join-Path $EvidenceDirectory ($Name + '.json')
  if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { return $null }
  try { return (Get-Content -LiteralPath $path -Raw | ConvertFrom-Json) } catch { throw ("Sanitized evidence file '{0}.json' is invalid." -f $Name) }
}
function Get-SafeVersion {
  param($Evidence)
  if (-not $Evidence) { return 'not recorded' }
  $candidate = [string]$Evidence.version
  if (-not $candidate) { $candidate = [string]$Evidence.installedVersion }
  if ($candidate -notmatch '^[A-Za-z0-9._+-]{1,40}$') { return 'not recorded' }
  return $candidate
}
function Get-SafeMilliseconds {
  param($Value)
  $parsed = 0
  if ([int]::TryParse([string]$Value,[ref]$parsed) -and $parsed -ge 0 -and $parsed -le 3600000) { return $parsed }
  return $null
}
$evidenceRoot = [System.IO.Path]::GetFullPath($EvidenceDirectory)
if ($evidenceRoot.StartsWith('\\')) { throw 'Network evidence paths are not allowed.' }
if (-not (Test-Path -LiteralPath $evidenceRoot -PathType Container)) { throw 'Evidence directory does not exist.' }
$fullOutput = [System.IO.Path]::GetFullPath($OutputPath)
if ($fullOutput.StartsWith('\\')) { throw 'Network report paths are not allowed.' }
if (Test-Path -LiteralPath $fullOutput) { throw 'Refusing to overwrite an existing report.' }
$model = if ($DeviceModel -match '^[A-Za-z0-9 ._-]{1,60}$') { $DeviceModel } else { 'owner-entered model omitted by sanitizer' }
$android = if ($AndroidVersion -match '^[A-Za-z0-9._+-]{1,30}$') { $AndroidVersion } else { 'not recorded' }
$startup = Read-SafeEvidence 'startup'
$crash = Read-SafeEvidence 'crash-anr'
$navigation = Read-SafeEvidence 'navigation'
$hierarchy = Read-SafeEvidence 'hierarchy'
$vault = Read-SafeEvidence 'vault-timing'
$install = Read-SafeEvidence 'install'
$sections = @('# LifeOS Android Runtime Report','',('Generated UTC: {0}' -f [DateTime]::UtcNow.ToString('yyyy-MM-ddTHH:mm:ssZ')),('Device: {0}; Android: {1}' -f $model,$android),'')
if ($install) { $sections += '## Installed package'; $sections += ('- Package: `{0}`' -f 'com.lifeos.personal'); $sections += ('- Version: `{0}` (code `{1}`)' -f (Get-SafeVersion $install),([string]$install.installedVersionCode -replace '[^0-9]','')); $sections += ('- In-place update recorded: {0}' -f [bool]($install.installMode -eq 'in-place update (-r)')); $sections += '' }
if ($startup) {
  $sections += '## Startup';
  $sections += ('- Version: `{0}`' -f (Get-SafeVersion $startup));
  foreach ($kind in @('coldActivityLaunchMs','warmActivityLaunchMs')) {
    $valid = @(); foreach ($value in @($startup.$kind)) { $ms = Get-SafeMilliseconds $value; if ($null -ne $ms) { $valid += $ms } }
    $sections += ('- {0}: {1}' -f $kind, $(if ($valid.Count) { ($valid -join ', ') + ' ms' } else { 'not recorded' }))
  }
  $sections += '- Timing is activity launch timing, not time-to-interactive.'; $sections += ''
}
if ($crash) {
  $sections += '## Package crash/ANR history'
  if ($null -ne $crash.crashExitRecords) { $sections += ('- Crash exit records: {0}' -f [int]$crash.crashExitRecords) } else { $sections += '- Crash exit records: not parsed' }
  if ($null -ne $crash.anrExitRecords) { $sections += ('- ANR exit records: {0}' -f [int]$crash.anrExitRecords) } else { $sections += '- ANR exit records: not parsed' }
  $sections += ('- Parse status: {0}' -f $(if ([string]$crash.parseStatus -in @('parsed','no package exit records reported')) { [string]$crash.parseStatus } else { 'platform output unavailable or unrecognized' }))
  $sections += '- Source is package-scoped Android process-exit history; this is not a live monitor.'; $sections += ''
}
if ($hierarchy) {
  $sections += '## UI hierarchy'; $sections += ('- Node count: {0}' -f [int]$hierarchy.hierarchyNodeCount)
  foreach ($label in @('Home','Dashboard','Finance','Vault','Settings')) {
    $count = 0; if ($hierarchy.allowlistedStaticLabelCounts.PSObject.Properties.Name -contains $label) { $count = [int]$hierarchy.allowlistedStaticLabelCounts.$label }
    $sections += ('- Static label `{0}`: {1}' -f $label,$count)
  }
  $sections += '- Raw hierarchy text was not retained.'; $sections += ''
}
if ($navigation) {
  $sections += '## Navigation';
  foreach ($check in @($navigation.navigationChecks)) {
    if ([string]$check.destination -in @('Dashboard','Finance','Vault')) { $sections += ('- {0}: {1}' -f $check.destination,$(if ([bool]$check.passed) { 'PASS' } else { 'FAIL' })) }
  }
  $sections += ''
}
if ($vault) {
  $sections += '## Vault setup timing';
  $allowedStages = @('owner_check','owner_recheck','random_material','passphrase_kdf','passphrase_wrap','recovery_wrap','initialize_rpc','setup_commit_reconciliation','expo_aes_key_import','expo_aes_gcm_encrypt','expo_aes_combined_output')
  $allowedPhases = @('started','completed','failed')
  foreach ($event in @($vault.events)) {
    if ([string]$event.stage -in $allowedStages -and [string]$event.phase -in $allowedPhases) {
      $elapsed = Get-SafeMilliseconds $event.elapsedMs
      if ($null -ne $elapsed) { $sections += ('- `{0}` {1}: {2} ms' -f $event.stage,$event.phase,$elapsed) }
      else { $sections += ('- `{0}` {1}' -f $event.stage,$event.phase) }
    }
  }
  $sections += ('- Sanitized timing events: {0}; raw log lines were not retained.' -f [int]$vault.eventCount); $sections += ''
}
$sections += '## Privacy'; $sections += '- This report contains only allowlisted package metadata, stage labels, navigation results and timing/counter values.'; $sections += '- Screenshots are not embedded. Keep any locally captured screenshot private and delete it after review.'; $sections += '- This report does not establish production readiness or close Android P0 by itself.'
$parent = Split-Path -Parent $fullOutput
if (-not (Test-Path -LiteralPath $parent -PathType Container)) { New-Item -ItemType Directory -Path $parent -Force | Out-Null }
$encoding = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($fullOutput,($sections -join [Environment]::NewLine),$encoding)
Write-Output ([pscustomobject]@{ reportPath = $fullOutput; screenshotsIncluded = $false; rawLogsIncluded = $false; rawHierarchyIncluded = $false })
