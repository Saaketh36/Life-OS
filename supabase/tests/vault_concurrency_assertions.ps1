param(
  [Parameter(Mandatory)][string]$PsqlPath,
  [Parameter(Mandatory)][string]$Port,
  [Parameter(Mandatory)][string]$Database
)

$ErrorActionPreference = 'Stop'
$prefix = Join-Path $env:TEMP ('lifeos-vault-concurrency-' + [guid]::NewGuid().ToString('N'))
$initialize = "$prefix-init.sql"
$first = "$prefix-first.sql"
$second = "$prefix-second.sql"
$usage = "$prefix-usage.sql"
$stdout = "$prefix-worker.out"
$stderr = "$prefix-worker.err"
$secondStdout = "$prefix-contender.out"
$secondStderr = "$prefix-contender.err"
$arguments = @('-X','-h','127.0.0.1','-p',$Port,'-U','postgres','-d',$Database,'-v','ON_ERROR_STOP=1','-q')
$owner = '30000000-0000-4000-8000-000000000002'

@"
set role authenticated;
select set_config('request.jwt.claim.sub','$owner',false);
select public.initialize_vault(
  replace(encode(decode(repeat('11',16),'hex'),'base64'),E'\n',''),
  replace(encode(decode(repeat('12',60),'hex'),'base64'),E'\n',''),
  replace(encode(decode(repeat('13',60),'hex'),'base64'),E'\n',''));
select public.set_vault_quota(150);
reset role;
"@ | Set-Content -LiteralPath $initialize -Encoding utf8

@"
begin;
set role authenticated;
select set_config('request.jwt.claim.sub','$owner',true);
select public.reserve_vault_entry('42000000-0000-4000-8000-000000000001','43000000-0000-4000-8000-000000000001','note',3,null,
  replace(encode(decode(repeat('21',29),'hex'),'base64'),E'\n',''),replace(encode(decode(repeat('22',60),'hex'),'base64'),E'\n',''));
select pg_sleep(2);
commit;
"@ | Set-Content -LiteralPath $first -Encoding utf8

@"
set role authenticated;
select set_config('request.jwt.claim.sub','$owner',false);
select public.reserve_vault_entry('42000000-0000-4000-8000-000000000002','43000000-0000-4000-8000-000000000002','note',3,null,
  replace(encode(decode(repeat('21',29),'hex'),'base64'),E'\n',''),replace(encode(decode(repeat('22',60),'hex'),'base64'),E'\n',''));
"@ | Set-Content -LiteralPath $second -Encoding utf8

@"
set role authenticated;
select set_config('request.jwt.claim.sub','$owner',false);
select public.get_vault_usage()->>'reserved_bytes';
reset role;
"@ | Set-Content -LiteralPath $usage -Encoding utf8

try {
  & $PsqlPath @arguments -f $initialize
  if ($LASTEXITCODE -ne 0) { throw 'Could not initialize the isolated concurrency fixture.' }

  $workerArgs = @($arguments + @('-f',$first))
  $worker = Start-Process -FilePath $PsqlPath -ArgumentList $workerArgs -PassThru -WindowStyle Hidden `
    -RedirectStandardOutput $stdout -RedirectStandardError $stderr
  $deadline = (Get-Date).AddSeconds(4)
  $lockQuery = "select count(*) from pg_locks where locktype='advisory' and classid=178055::oid and objid=11::oid and objsubid=2 and granted"
  $lockHeld = $false
  while ((Get-Date) -lt $deadline -and -not $lockHeld) {
    if ($worker.HasExited) { break }
    $lockResult = @(& $PsqlPath @arguments -At -c $lockQuery)
    if ($LASTEXITCODE -eq 0 -and $lockResult[-1] -eq '1') { $lockHeld = $true; break }
    Start-Sleep -Milliseconds 50
  }
  if (-not $lockHeld) {
    $worker.WaitForExit()
    $details = (Get-Content -LiteralPath $stdout -Raw -ErrorAction SilentlyContinue) + (Get-Content -LiteralPath $stderr -Raw -ErrorAction SilentlyContinue)
    throw "First reservation did not acquire its transaction lock: $($details -replace '[\r\n]+',' ')"
  }
  $contenderArgs = @($arguments + @('-f',$second))
  $contender = Start-Process -FilePath $PsqlPath -ArgumentList $contenderArgs -PassThru -WindowStyle Hidden `
    -RedirectStandardOutput $secondStdout -RedirectStandardError $secondStderr
  $contender.WaitForExit()
  $secondOutput = (Get-Content -LiteralPath $secondStdout -Raw) + (Get-Content -LiteralPath $secondStderr -Raw)
  $worker.WaitForExit()
  $firstOutput = (Get-Content -LiteralPath $stdout -Raw -ErrorAction SilentlyContinue) + (Get-Content -LiteralPath $stderr -Raw -ErrorAction SilentlyContinue)
  if ($firstOutput -notmatch '42000000-0000-4000-8000-000000000001' -or $firstOutput -match 'ERROR:') {
    throw "First concurrent reservation failed: $($firstOutput -replace '[\r\n]+',' ')"
  }
  if ($secondOutput -notmatch 'VAULT_QUOTA_EXCEEDED') {
    throw 'The competing reservation was not rejected by the serialized quota check.'
  }

  $usageRows = @(& $PsqlPath @arguments -At -f $usage)
  if ($LASTEXITCODE -ne 0 -or $usageRows[-1] -ne '120') { throw 'Concurrent reservation accounting did not retain exactly one 120-byte reservation.' }
  Write-Output 'Vault quota concurrency regression passed: exactly one reservation committed under a 150-byte cap.'
} finally {
  foreach ($path in @($initialize,$first,$second,$usage,$stdout,$stderr,$secondStdout,$secondStderr)) {
    Remove-Item -LiteralPath $path -ErrorAction SilentlyContinue
  }
}
