# Static preview checks only. A successful result does not prove at-rest encryption on a device.
[CmdletBinding()]
param(
  [Parameter(Mandatory)][string]$ApkPath,
  [string]$AaptPath = 'aapt.exe'
)
$ErrorActionPreference = 'Stop'
$apk = (Resolve-Path -LiteralPath $ApkPath).Path
function Read-LifeOSAndroidResource {
  param([string[]]$Options)
  $result = @(& $AaptPath dump @Options 2>$null)
  if ($LASTEXITCODE -ne 0) { throw 'aapt could not inspect this APK.' }
  return $result
}
$manifest = Read-LifeOSAndroidResource @('xmltree',$apk,'AndroidManifest.xml')
if (-not ($manifest -match 'package="com\.lifeos\.personal"') -or
    -not ($manifest -match 'android:allowBackup\(0x[0-9a-f]+\)=\(type 0x12\)0x0$')) {
  throw 'LifeOS package or disabled Android backup not verified.'
}
$resources = Read-LifeOSAndroidResource @('--values','resources',$apk)
foreach ($attribute in 'fullBackupContent','dataExtractionRules') {
  $line = @($manifest -match "android:$attribute\(")
  if ($line.Count -ne 1 -or $line[0] -notmatch '=@(0x[0-9a-f]+)$') { throw "Missing $attribute." }
  $id = $Matches[1]
  $entry = @($resources | Select-String "^\s*resource $id " -Context 0,1)
  if ($entry.Count -ne 1 -or $entry[0].Context.PostContext[0] -notmatch '"(res/[^"]+\.xml)"') {
    throw "Cannot resolve $attribute resource."
  }
  $xml = Read-LifeOSAndroidResource @('xmltree',$apk,$Matches[1])
  $rules = @($xml | ForEach-Object {
    if ($_ -match '^\s*E: ([\w-]+)') { $Matches[1] }
    elseif ($_ -match '^\s*A: (domain|path)="([^"]+)"') { $Matches[1] + '=' + $Matches[2] }
    elseif ($_ -match '\S') { throw "Unexpected $attribute setting." }
  })
  $policy = 'include domain=sharedpref path=. exclude domain=sharedpref path=SecureStore'
  $expected = if ($attribute -eq 'fullBackupContent') { "full-backup-content $policy" }
              else { "data-extraction-rules cloud-backup $policy device-transfer $policy" }
  if (($rules -join ' ') -cne $expected) { throw "Review changed $attribute policy before accepting this APK." }
}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive = [IO.Compression.ZipFile]::OpenRead($apk)
try {
  $libraries = @($archive.Entries | Where-Object FullName -Match '^lib/[^/]+/libexpo-sqlite\.so$')
  if (-not ($libraries.FullName -contains 'lib/arm64-v8a/libexpo-sqlite.so')) { throw 'Missing arm64 SQLite library.' }
  foreach ($library in $libraries) {
    if ($library.Length -gt 32MB) { throw 'Unexpected SQLite library size.' }
    $reader = [IO.BinaryReader]::new($library.Open())
    try { $binary = [Text.Encoding]::ASCII.GetString($reader.ReadBytes([int]$library.Length)) }
    finally { $reader.Dispose() }
    foreach ($marker in 'sqlcipher','cipher_version','cipher_integrity_check') {
      if (-not $binary.Contains($marker)) { throw "Missing SQLCipher marker in $($library.FullName)." }
    }
  }
  "Checked Android backup policy and SQLCipher markers in $($libraries.Count) SQLite libraries."
} finally { $archive.Dispose() }
