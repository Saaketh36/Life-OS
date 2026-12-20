# Requires PowerShell 7. Run against the output of EAS build:inspect --stage archive.
param([Parameter(Mandatory)][string] $Archive)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$dir = (Resolve-Path -LiteralPath $Archive).Path
if ($dir -eq $root) { throw 'Use a separate EAS archive inspection directory.' }
$expected = @(git -C $root ls-files -co --exclude-standard -- apps/client |
  Where-Object { $_ -notmatch '^apps/client/tests/' })
if ($LASTEXITCODE -ne 0 -or $expected.Count -eq 0) { throw 'Unable to enumerate client inputs.' }
$files = @(Get-ChildItem -LiteralPath $dir -File -Recurse -Force)
$names = @($files | ForEach-Object { [IO.Path]::GetRelativePath($dir, $_.FullName).Replace('\','/') })
foreach ($required in 'package.json','package-lock.json','app.json','app.config.ts','eas.json','app/_layout.tsx') {
  if ("apps/client/$required" -cnotin $names) { throw "Missing required client file $required" }
}
if ($names -match '(^|/)(\.env($|\.)|credentials\.json$|node_modules/)|\.(keystore|jks|p12|pem|db|sqlite|dump|bak)$') {
  throw 'Unexpected private or generated files in the archive.'
}
if (Compare-Object $expected $names -CaseSensitive) { throw 'Archive differs from the expected client file list.' }
foreach ($name in $names) {
  $source = Get-FileHash -LiteralPath (Join-Path $root $name) -Algorithm SHA256
  $copy = Get-FileHash -LiteralPath (Join-Path $dir $name) -Algorithm SHA256
  if ($source.Hash -ne $copy.Hash) { throw "Content mismatch in $name" }
}
Write-Output "EAS archive verified. $($names.Count) matching client files, $(($files | Measure-Object Length -Sum).Sum) bytes."