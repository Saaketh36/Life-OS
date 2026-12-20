$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '../scripts/statement_012_checkpoint.ps1')

function Assert-LifeOSRejected([scriptblock]$Check) {
  try { & $Check | Out-Null } catch { return }
  throw 'Unsafe synthetic checkpoint was accepted.'
}

$command = Join-Path $PSScriptRoot '../scripts/backup_hosted_before_004_009.ps1'
$null = [scriptblock]::Create((Get-Content -LiteralPath $command -Raw))
$entries = @('1; 2615 100 SCHEMA - private postgres')
foreach ($table in $statement012Tables) {
  $entries += "2; 1259 101 TABLE public $table postgres"
  $entries += "3; 0 101 TABLE DATA public $table postgres"
}
Assert-Statement012Archive $entries
foreach ($entry in $entries) {
  Assert-LifeOSRejected { Assert-Statement012Archive ($entries -cne $entry) }
  Assert-LifeOSRejected { Assert-Statement012Archive ($entries + $entry) }
}
'Archive inventory passed complete, missing and duplicate section checks.'
$ref = 'ifyauujemdbwyybemkhw'
$data = 'a' * 64
$sql = 'B' * 64
$verifier = 'C' * 64
$pass = "PASS|$data|none"
$record = [ordered]@{
  projectRef = $ref
  migration = '012'
  backupSha = 'F' * 64
}
$record.dataSha = Read-Statement012Digest -Lines @('17.1|true','SSL connection', $pass) -Baseline ''
$record.candidateSha = $sql
$record.verifierSha = $verifier
$record = $record | ConvertTo-Json | ConvertFrom-Json
Assert-Statement012Checkpoint $record $ref $sql $verifier
if ((Read-Statement012Digest @($pass) $record.dataSha) -cne $data) { throw 'Digest not preserved.' }

Assert-LifeOSRejected { Read-Statement012Digest @() '' }
Assert-LifeOSRejected { Read-Statement012Digest @($pass,$pass) '' }
Assert-LifeOSRejected { Read-Statement012Digest @("FAIL|$data|tables") '' }
Assert-LifeOSRejected { Read-Statement012Digest @("PASS|$data|tables") '' }
Assert-LifeOSRejected { Read-Statement012Digest @($pass) ('0' * 64) }
Assert-LifeOSRejected { Assert-Statement012Checkpoint $record $ref ('D' * 64) $verifier }
Assert-LifeOSRejected { Assert-Statement012Checkpoint $record $ref $sql ('E' * 64) }
Assert-LifeOSRejected { Assert-Statement012Checkpoint $record ('x' * 20) $sql $verifier }
foreach ($field in 'projectRef','migration','backupSha','candidateSha','verifierSha','dataSha') {
  $broken = $record | ConvertTo-Json | ConvertFrom-Json
  $broken.$field = 'bad'
  Assert-LifeOSRejected { Assert-Statement012Checkpoint $broken $ref $sql $verifier }
}
'Statement 012 checkpoint round trip and 14 negative cases passed. No connection attempted.'
