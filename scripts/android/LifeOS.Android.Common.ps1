# Shared helpers for the LifeOS-only Android diagnostics. Compatible with Windows PowerShell 5.1.
$script:LifeOSPackageName = 'com.lifeos.personal'
$script:LifeOSDefaultAdb = 'C:\Projects\LifeOS\platform-tools\adb.exe'
$script:LifeOSAdbPath = $null

function Initialize-LifeOSAdb {
  param([string]$AdbPath = $script:LifeOSDefaultAdb)
  if (-not (Test-Path -LiteralPath $AdbPath -PathType Leaf)) { throw 'ADB executable was not found; no device command was run.' }
  $script:LifeOSAdbPath = (Resolve-Path -LiteralPath $AdbPath).Path
}

function Resolve-LifeOSDevice {
  param([string]$Serial)
  if (-not $script:LifeOSAdbPath) { Initialize-LifeOSAdb }
  $listing = @(& $script:LifeOSAdbPath devices -l 2>$null)
  if ($LASTEXITCODE -ne 0) { throw 'ADB device discovery failed.' }
  $devices = @()
  foreach ($line in $listing) {
    if ([string]$line -match '^([^\s]+)\s+(device|unauthorized|offline)(?:\s|$)') {
      $devices += [pscustomobject]@{ Serial = $Matches[1]; State = $Matches[2] }
    }
  }
  if ($Serial) {
    $selected = @($devices | Where-Object { $_.Serial -eq $Serial })
    if ($selected.Count -ne 1 -or $selected[0].State -ne 'device') { throw 'The requested Android device is not uniquely authorized.' }
    return [string]$selected[0].Serial
  }
  $authorized = @($devices | Where-Object { $_.State -eq 'device' })
  if ($authorized.Count -ne 1) { throw 'Connect and authorize exactly one Android device, or pass its serial explicitly.' }
  return [string]$authorized[0].Serial
}

function Invoke-LifeOSAdb {
  param(
    [Parameter(Mandatory = $true)][string[]]$Arguments,
    [string]$Serial
  )
  $device = Resolve-LifeOSDevice -Serial $Serial
  $output = @(& $script:LifeOSAdbPath -s $device @Arguments 2>&1)
  if ($LASTEXITCODE -ne 0) { throw ("ADB operation failed ({0}); raw output suppressed." -f $Arguments[0]) }
  return @($output | ForEach-Object { [string]$_ })
}

function Assert-LifeOSInstalled {
  param([string]$Serial)
  $paths = @(Invoke-LifeOSAdb -Serial $Serial -Arguments @('shell','pm','path',$script:LifeOSPackageName))
  if (-not ($paths | Where-Object { $_ -match '^package:' })) { throw 'LifeOS is not installed on the authorized device.' }
}

function Get-LifeOSInstalledApkHash {
  param([string]$Serial)
  $paths = @(Invoke-LifeOSAdb -Serial $Serial -Arguments @('shell','pm','path',$script:LifeOSPackageName))
  if ($paths.Count -ne 1 -or [string]$paths[0] -cnotmatch '^package:(/data/app/[-A-Za-z0-9_=~./]+/base\.apk)$') {
    throw 'Expected a single installed LifeOS base APK. Cannot verify this installation.'
  }
  $baseApk = $Matches[1]
  $digest = @(Invoke-LifeOSAdb -Serial $Serial -Arguments @('shell','sha256sum',$baseApk))
  if ($digest.Count -ne 1 -or [string]$digest[0] -notmatch '^([a-f0-9]{64})\s+') {
    throw 'Could not read the installed LifeOS APK digest.'
  }
  return $Matches[1].ToUpperInvariant()
}

function Get-LifeOSVersion {
  param([string]$Serial)
  Assert-LifeOSInstalled -Serial $Serial
  $lines = @(Invoke-LifeOSAdb -Serial $Serial -Arguments @('shell','dumpsys','package',$script:LifeOSPackageName))
  $versionName = 'unknown'
  $versionCode = 'unknown'
  foreach ($line in $lines) {
    if ($versionName -eq 'unknown' -and [string]$line -match 'versionName=([A-Za-z0-9._+-]+)') { $versionName = $Matches[1] }
    if ($versionCode -eq 'unknown' -and [string]$line -match 'versionCode=(\d+)') { $versionCode = $Matches[1] }
  }
  return [pscustomobject]@{ Package = $script:LifeOSPackageName; VersionName = $versionName; VersionCode = $versionCode }
}

function Get-LifeOSWindowFocus {
  param([string[]]$Lines)
  # Other apps, the IME and lock screen can appear above the resumed activity.
  # A list of windows is not evidence of input focus.
  $focus = @($Lines | Where-Object { $_ -cmatch '^\s*mCurrentFocus=' })
  if ($focus.Count -ne 1 -or $focus[0] -cnotmatch '^\s*mCurrentFocus=Window\{[^}]*\bu\d+\s+([A-Za-z0-9_.]+)/') { return '' }
  return $Matches[1]
}

function Get-LifeOSForegroundPackage {
  param([string]$Serial)
  $lines = @(Invoke-LifeOSAdb -Serial $Serial -Arguments @('shell','dumpsys','window','displays'))
  return Get-LifeOSWindowFocus -Lines $lines
}

function Assert-LifeOSForeground {
  param([string]$Serial)
  if ((Get-LifeOSForegroundPackage -Serial $Serial) -ne $script:LifeOSPackageName) {
    throw 'LifeOS is not the foreground application; no screenshot or UI action was taken.'
  }
}

function Write-LifeOSSafeEvidence {
  param([Parameter(Mandatory = $true)][string]$Directory, [Parameter(Mandatory = $true)][string]$Name, [Parameter(Mandatory = $true)]$Data)
  $safeNames = @('install','startup','crash-anr','hierarchy','navigation','vault-timing')
  if ($Name -notin $safeNames) { throw 'Evidence name is not allowlisted.' }
  $fullDirectory = [System.IO.Path]::GetFullPath($Directory)
  if ($fullDirectory.StartsWith('\\')) { throw 'Network evidence paths are not allowed.' }
  if (-not (Test-Path -LiteralPath $fullDirectory -PathType Container)) { New-Item -ItemType Directory -Path $fullDirectory -Force | Out-Null }
  $path = Join-Path $fullDirectory ($Name + '.json')
  if (Test-Path -LiteralPath $path) { throw 'Evidence file already exists; choose a new empty directory.' }
  $json = ConvertTo-Json -InputObject $Data -Depth 6
  $encoding = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllText($path, $json, $encoding)
  return $path
}

function Get-LifeOSUiDocument {
  param([string]$Serial)
  Assert-LifeOSForeground -Serial $Serial
  $token = [Guid]::NewGuid().ToString('N')
  $remotePath = '/data/local/tmp/lifeos-ui-' + $token + '.xml'
  $localPath = Join-Path ([System.IO.Path]::GetTempPath()) ('lifeos-ui-' + $token + '.xml')
  try {
    [void](Invoke-LifeOSAdb -Serial $Serial -Arguments @('shell','uiautomator','dump','--compressed',$remotePath))
    [void](Invoke-LifeOSAdb -Serial $Serial -Arguments @('pull',$remotePath,$localPath))
    Assert-LifeOSForeground -Serial $Serial
    $settings = New-Object System.Xml.XmlReaderSettings
    $settings.DtdProcessing = [System.Xml.DtdProcessing]::Prohibit
    $settings.XmlResolver = $null
    $reader = [System.Xml.XmlReader]::Create($localPath,$settings)
    try {
      $document = New-Object System.Xml.XmlDocument
      $document.XmlResolver = $null
      $document.Load($reader)
      return $document
    } finally { $reader.Dispose() }
  } finally {
    Remove-Item -LiteralPath $localPath -Force -ErrorAction SilentlyContinue
    try { [void](Invoke-LifeOSAdb -Serial $Serial -Arguments @('shell','rm','-f',$remotePath)) } catch { }
  }
}

function Wait-LifeOSLaunchFocus {
  param([string]$Serial)
  # Android can finish the timed launch before transferring focus.
  for ($attempt = 0; $attempt -lt 5; $attempt++) {
    if ((Get-LifeOSForegroundPackage -Serial $Serial) -eq $script:LifeOSPackageName) { return }
    Start-Sleep -Milliseconds 300
  }
  Assert-LifeOSForeground -Serial $Serial
}

function Find-LifeOSTab {
  param($Nodes, [string]$Label)
  # Polar's dashboard cards share tab labels. Only the navigation container
  # has Quick Add, Home, Finance and Vault as direct siblings.
  $anchors = @($Nodes | Where-Object {
    $_.GetAttribute('content-desc') -ceq 'Quick add transaction' -and
    $_.GetAttribute('clickable') -ceq 'true'
  })
  if ($anchors.Count -ne 1) { return }
  $siblings = $anchors[0].ParentNode.SelectNodes('./node')
  $names = @($siblings | ForEach-Object { $_.GetAttribute('content-desc') })
  if ('Finance' -cnotin $names -or 'Vault' -cnotin $names -or
      ('Home' -cnotin $names -and 'Dashboard' -cnotin $names)) { return }
  $buttons = @($siblings | Where-Object {
    $_.GetAttribute('content-desc') -ceq $Label -and
    $_.GetAttribute('clickable') -ceq 'true' -and
    $_.GetAttribute('enabled') -ceq 'true'
  })
  if ($buttons.Count -eq 1) { return $buttons[0] }
}
