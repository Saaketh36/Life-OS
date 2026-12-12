[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$OutputPath,
  [switch]$AllowSensitiveContent,
  [string]$Serial,
  [string]$AdbPath = 'C:\Projects\LifeOS\platform-tools\adb.exe'
)
$ErrorActionPreference = 'Stop'
if (-not $AllowSensitiveContent) { throw 'Pass -AllowSensitiveContent only after confirming the visible LifeOS screen is safe to capture.' }
. (Join-Path $PSScriptRoot 'LifeOS.Android.Common.ps1')
Initialize-LifeOSAdb -AdbPath $AdbPath
Assert-LifeOSInstalled -Serial $Serial
Assert-LifeOSForeground -Serial $Serial
$fullPath = [System.IO.Path]::GetFullPath($OutputPath)
if ($fullPath.StartsWith('\\')) { throw 'Network screenshot paths are not allowed.' }
if ([System.IO.Path]::GetExtension($fullPath) -ine '.png') { throw 'Screenshot output must be a .png file.' }
if (Test-Path -LiteralPath $fullPath) { throw 'Refusing to overwrite an existing screenshot.' }
$parent = Split-Path -Parent $fullPath
if (-not (Test-Path -LiteralPath $parent -PathType Container)) { New-Item -ItemType Directory -Path $parent -Force | Out-Null }
$token = [Guid]::NewGuid().ToString('N')
$remotePath = '/data/local/tmp/lifeos-screen-' + $token + '.png'
$captured = $false
try {
  Assert-LifeOSForeground -Serial $Serial
  [void](Invoke-LifeOSAdb -Serial $Serial -Arguments @('shell','screencap','-p',$remotePath))
  Assert-LifeOSForeground -Serial $Serial
  [void](Invoke-LifeOSAdb -Serial $Serial -Arguments @('pull',$remotePath,$fullPath))
  Assert-LifeOSForeground -Serial $Serial
  if (-not (Test-Path -LiteralPath $fullPath -PathType Leaf)) { throw 'Screenshot capture did not produce a local file.' }
  $captured = $true
  Write-Output ([pscustomobject]@{ captured = $true; foregroundPackage = $script:LifeOSPackageName; localPath = $fullPath; rawScreenshotContainsVisibleAppData = $true; shareExternally = $false })
} catch {
  Remove-Item -LiteralPath $fullPath -Force -ErrorAction SilentlyContinue
  throw
} finally {
  try { [void](Invoke-LifeOSAdb -Serial $Serial -Arguments @('shell','rm','-f',$remotePath)) } catch { }
  if (-not $captured) { Remove-Item -LiteralPath $fullPath -Force -ErrorAction SilentlyContinue }
}
