$ErrorActionPreference = 'Stop'
$psql = 'C:\Program Files\PostgreSQL\16\bin\psql.exe'
$pgctl = 'C:\Program Files\PostgreSQL\16\bin\pg_ctl.exe'
$createdb = 'C:\Program Files\PostgreSQL\16\bin\createdb.exe'
$cluster = 'C:\workspace\lifeos-pgdata'
$port = '55432'
$database = 'lifeos_advanced_' + (Get-Date -Format 'yyyyMMddHHmmss')
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$bootstrap = Join-Path $env:TEMP ($database + '_bootstrap.sql')
$diagnosticOutput = Join-Path $env:TEMP ($database + '_function_diagnostic.txt')
$log = Join-Path (Split-Path -Parent $cluster) ($database + '_postgres.log')

$tlsRegression = Join-Path $PSScriptRoot 'backup_tls_diagnostics.tests.ps1'
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $tlsRegression
if ($LASTEXITCODE -ne 0) { throw 'Backup TLS diagnostic regression tests failed.' }
function Invoke-Migration010Verification($phase, $dataSha, $rpcSha) {
  $rows = @(& $psql -X -h 127.0.0.1 -p $port -U postgres -d $database -v ON_ERROR_STOP=1 -qAt -F '|' `
    -v "phase=$phase" -v "baseline_data=$dataSha" -v "baseline_rpc=$rpcSha" -f $migrationChecks)
  if ($LASTEXITCODE -ne 0 -or $rows.Count -ne 14) { throw "Migration 010 $phase verification did not return all checks." }
  return $rows
}
function Invoke-Vault011Verification($phase, $dataSha, $rpcSha) {
  $rows = @(& $psql -X -h 127.0.0.1 -p $port -U postgres -d $database -v ON_ERROR_STOP=1 -qAt -F '|' `
    -v "phase=$phase" -v "baseline_data=$dataSha" -v "baseline_rpcs=$rpcSha" -f $vault011Checks)
  if ($LASTEXITCODE -ne 0 -or $rows.Count -ne 17) { throw "Vault 011 $phase verification did not return all read-only checks." }
  $parsed = @($rows | ForEach-Object { ,($_ -split '\|',6) })
  if (@($parsed | Where-Object { $_.Count -ne 6 -or $_[2] -notin @('PASS','FAIL') }).Count -gt 0) {
    throw "Vault 011 $phase verification returned an invalid result shape."
  }
  return $rows
}

@'
do $$ begin
  if not exists(select from pg_roles where rolname='authenticated') then create role authenticated; end if;
  if not exists(select from pg_roles where rolname='anon') then create role anon; end if;
end $$;
create schema auth;
create table auth.users(id uuid primary key,email text);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
grant usage on schema auth to authenticated,anon;
grant execute on function auth.uid() to authenticated,anon;
create schema extensions;
create extension pgcrypto with schema extensions;
create schema supabase_migrations;
create table supabase_migrations.schema_migrations(version text primary key,name text);
create schema storage;
create table storage.buckets(id text primary key,name text not null,public boolean not null,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text not null,name text not null,metadata jsonb not null default '{}'::jsonb,unique(bucket_id,name));
alter table storage.objects enable row level security;
grant usage on schema storage to authenticated,anon;
grant select,insert,update,delete on storage.objects to authenticated,anon;
'@ | Set-Content -LiteralPath $bootstrap -Encoding utf8

& $pgctl -D $cluster -o "-h 127.0.0.1 -p $port" -l $log start
if ($LASTEXITCODE -ne 0) { throw 'Local PostgreSQL could not start.' }
try {
  & $createdb -h 127.0.0.1 -p $port -U postgres $database
  if ($LASTEXITCODE -ne 0) { throw 'Could not create isolated test database.' }
  $files = @($bootstrap,
    (Join-Path $root 'supabase/migrations/202611240001_core.sql'),
    (Join-Path $root 'supabase/migrations/202611240002_finance.sql'),
    (Join-Path $root 'supabase/migrations/202611240003_dashboard.sql'),
    (Join-Path $root 'supabase/tests/verify_manual_baseline_readonly.sql'),
    (Join-Path $root 'supabase/tests/function_fingerprint_assertions.sql'),
    (Join-Path $root 'supabase/tests/diagnose_hosted_function_definitions_readonly.sql'),
    (Join-Path $root 'supabase/migrations/202611260004_finance_accounts.sql'),
    (Join-Path $root 'supabase/migrations/202611260005_finance_categories.sql'),
    (Join-Path $root 'supabase/migrations/202611260006_finance_analytics.sql'),
    (Join-Path $root 'supabase/migrations/202611260007_finance_tags.sql'),
    (Join-Path $root 'supabase/migrations/202611260008_finance_recurring.sql'),
    (Join-Path $root 'supabase/migrations/202611260009_finance_goals.sql'),
    (Join-Path $root 'supabase/tests/finance_smoke.sql'),
    (Join-Path $root 'supabase/tests/finance_assertions.sql'),
    (Join-Path $root 'supabase/tests/account_assertions.sql'),
    (Join-Path $root 'supabase/tests/category_assertions.sql'),
    (Join-Path $root 'supabase/tests/analytics_assertions.sql'),
    (Join-Path $root 'supabase/tests/tag_assertions.sql'),
    (Join-Path $root 'supabase/tests/recurring_assertions.sql'),
    (Join-Path $root 'supabase/tests/goal_assertions.sql'),
    (Join-Path $root 'supabase/tests/recurring_proposal_assertions.sql'),
    (Join-Path $root 'supabase/tests/hosted_migrations_004_009_checks_readonly.sql'))
  foreach ($file in $files) {
    if ((Split-Path $file -Leaf) -eq 'verify_manual_baseline_readonly.sql') {
      $verification = & $psql -h 127.0.0.1 -p $port -U postgres -d $database -v ON_ERROR_STOP=1 -At -F '|' -f $file
      if ($LASTEXITCODE -ne 0 -or $verification -notmatch '^PASS\|') { throw "Core baseline schema verifier failed: $verification" }
      Write-Output "Core baseline schema verifier: $verification"
    } elseif ((Split-Path $file -Leaf) -eq 'diagnose_hosted_function_definitions_readonly.sql') {
      & $psql -h 127.0.0.1 -p $port -U postgres -d $database -v ON_ERROR_STOP=1 -q -o $diagnosticOutput -f $file
      if ($LASTEXITCODE -ne 0) { throw 'Read-only function diagnostic query failed to execute locally.' }
      Write-Output 'Read-only function diagnostic query syntax passed against local PostgreSQL.'
    } elseif ((Split-Path $file -Leaf) -eq 'hosted_migrations_004_009_checks_readonly.sql') {
      $hostedCheckRows = @(& $psql -h 127.0.0.1 -p $port -U postgres -d $database -v ON_ERROR_STOP=1 -At -F '|' -f $file)
      if ($LASTEXITCODE -ne 0) { throw 'Read-only hosted migration check query failed to execute locally.' }
      $parsedChecks = @($hostedCheckRows | ForEach-Object { ,($_ -split '\|',6) })
      if ($parsedChecks.Count -lt 90 -or @($parsedChecks | Where-Object { $_.Count -ne 6 -or $_[2] -notin @('PASS','FAIL') }).Count -gt 0) {
        throw 'Consolidated read-only check result shape or PASS/FAIL status was invalid.'
      }
      $tableSecurity = @($parsedChecks | Where-Object { $_[0] -eq 'rls' })
      $routineSecurity = @($parsedChecks | Where-Object { $_[0] -eq 'rpc_permissions' })
      $schemaCompatibility = @($parsedChecks | Where-Object { $_[0] -eq 'schema_compatibility' })
      $constraintChecks = @($parsedChecks | Where-Object { $_[0] -eq 'constraints' })
      $dataPreservation = @($parsedChecks | Where-Object { $_[0] -eq 'data_preservation' })
      $historyFailures = @($parsedChecks | Where-Object { $_[0] -eq 'migration_history' -and $_[2] -eq 'FAIL' })
      $unexpectedFailures = @($parsedChecks | Where-Object { $_[2] -eq 'FAIL' -and $_[0] -notin @('migration_history','data_preservation','overall') })
      $overallCheck = @($parsedChecks | Where-Object { $_[0] -eq 'overall' -and $_[1] -eq 'overall_status' })
      if ($tableSecurity.Count -ne 10 -or @($tableSecurity | Where-Object { $_[2] -ne 'PASS' }).Count -gt 0) {
        throw 'Local new-table RLS, owner-read policy, or direct-write permission assertions failed.'
      }
      if ($routineSecurity.Count -ne 10 -or @($routineSecurity | Where-Object { $_[2] -ne 'PASS' }).Count -gt 0) {
        throw 'Local RPC security-definer, search_path, or execute-grant assertions failed.'
      }
      if ($schemaCompatibility.Count -lt 2 -or @($schemaCompatibility | Where-Object { $_[2] -ne 'PASS' }).Count -gt 0) {
        throw 'Local post-migration schema compatibility assertions failed.'
      }
      if ($constraintChecks.Count -ne 5 -or @($constraintChecks | Where-Object { $_[2] -ne 'PASS' }).Count -gt 0) {
        throw 'Local critical constraint validation assertions failed.'
      }
      if ($dataPreservation.Count -ne 7 -or $overallCheck.Count -ne 1) {
        throw 'Consolidated result omitted data-preservation or overall status rows.'
      }
      if ($historyFailures.Count -eq 0 -or $unexpectedFailures.Count -gt 0 -or $overallCheck[0][2] -ne 'FAIL') {
        throw 'Local consolidated result had an unexpected overall status or non-environment failure.'
      }
      Write-Output "Consolidated read-only result passed local catalog checks: $($tableSecurity.Count) RLS tables, $($routineSecurity.Count) RPCs, $($schemaCompatibility.Count) schema checks, $($constraintChecks.Count) constraints. Local overall FAIL is expected because the isolated fixture has no hosted migration history and does not contain the pre-migration production row-count baseline."
    } else {
      & $psql -h 127.0.0.1 -p $port -U postgres -d $database -v ON_ERROR_STOP=1 -q -f $file
      if ($LASTEXITCODE -ne 0) { throw "Local SQL test failed at $(Split-Path $file -Leaf)." }
    }
  }

  $migrationChecks = Join-Path $root 'supabase/tests/hosted_migration_010_checks_readonly.sql'
  $migrationFiles = @(Get-ChildItem -LiteralPath (Join-Path $root 'supabase/migrations') -Filter '*.sql' | Sort-Object Name)
  if ($migrationFiles.Count -ne 12 -or $migrationFiles[-3].BaseName -ne '202611270010_finance_recurring_anchor_and_replay' -or $migrationFiles[-2].BaseName -ne '202611270011_vault_core' -or $migrationFiles[-1].BaseName -ne '202612020012_finance_statement_import') {
    throw 'The local fixture expects immutable migrations 001-011 followed by the draft Finance Statement Import migration 012.'
  }
  $historyRows = foreach ($migration in $migrationFiles[0..8]) {
    if ($migration.BaseName -cnotmatch '^([0-9]{12})_([a-z_]+)$') { throw 'Unexpected local migration filename.' }
    "('$($Matches[1])','$($Matches[2])')"
  }
  $historySql = 'INSERT INTO supabase_migrations.schema_migrations(version,name) VALUES ' + ($historyRows -join ',')
  $testArgs = @('-X','-h','127.0.0.1','-p',$port,'-U','postgres','-d',$database,'-v','ON_ERROR_STOP=1','-q')
  & $psql @testArgs -c $historySql
  if ($LASTEXITCODE -ne 0) { throw 'Could not seed local migration history.' }
  $pre = @(Invoke-Migration010Verification 'pre' '' '')
  if ($pre[-1] -notmatch '^overall\|migration_010\|PASS\|' -or @($pre -match '\|FAIL\|').Count) {
    throw "Migration 010 preflight unexpectedly failed: $($pre -match '\|FAIL\|')"
  }
  $dataSha = (($pre -match '^preservation\|finance_rows\|PASS\|')[0] -split '\|')[4]
  $rpcSha = (($pre -match '^preservation\|rpc_identity_and_grants\|PASS\|')[0] -split '\|')[4]
  & $psql @testArgs --single-transaction -f $migrationFiles[-3].FullName `
    -c "INSERT INTO supabase_migrations.schema_migrations VALUES ('202611270010','finance_recurring_anchor_and_replay')"
  if ($LASTEXITCODE -ne 0) { throw 'Migration 010 failed to apply to the local 001-009 fixture.' }
  $post = @(Invoke-Migration010Verification 'post' $dataSha $rpcSha)
  if ($post[-1] -notmatch '^overall\|migration_010\|PASS\|' -or @($post -match '\|FAIL\|').Count) {
    throw "Migration 010 post-verification unexpectedly failed: $($post -match '\|FAIL\|')"
  }
  $wrongPhase = @(Invoke-Migration010Verification 'pre' '' '')
  if ($wrongPhase[-1] -notmatch '^overall\|migration_010\|FAIL\|' -or -not ($wrongPhase -match '^migration_history\|exact_history\|FAIL\|')) {
    throw 'Migration 010 preflight did not reject a database already updated to 010.'
  }
  & $psql @testArgs -c "UPDATE public.finance_transactions SET note='Release fixture drift' WHERE id=(SELECT min(id::text)::uuid FROM public.finance_transactions)" `
    -c 'GRANT EXECUTE ON FUNCTION public.execute_finance_recurring(uuid,date) TO anon'
  if ($LASTEXITCODE -ne 0) { throw 'Could not simulate local data and grant drift.' }
  $drift = @(Invoke-Migration010Verification 'post' $dataSha $rpcSha)
  if ($drift[-1] -notmatch '^overall\|migration_010\|FAIL\|' -or
      -not ($drift -match '^preservation\|finance_rows\|FAIL\|') -or
      -not ($drift -match '^preservation\|rpc_identity_and_grants\|FAIL\|') -or
      -not ($drift -match '^rpc_permissions\|execute_finance_recurring\|FAIL\|')) {
    throw 'Migration 010 post-verification did not reject same-count record and anonymous grant drift.'
  }
  Write-Output 'Migration 010 pre/post verification passed locally and rejected history, data and grant drift.'
  $vault011Checks = Join-Path $root 'supabase/tests/hosted_vault_011_checks_readonly.sql'
  $vaultPre = Invoke-Vault011Verification 'pre' '' ''
  if ($vaultPre[-1] -notmatch '^overall\|migration_011\|PASS\|' -or @($vaultPre -match '\|FAIL\|').Count -gt 0) {
    $failed = ($vaultPre -match '\|FAIL\|' | ForEach-Object { ($_ -split '\|')[1] + '=' + (($_ -split '\|')[4]) }) -join ', '
    throw "Vault migration 011 preflight failed locally: $failed"
  }
  $vaultDataSha = (($vaultPre -match '^preservation\|profiles_and_finance_rows\|PASS\|')[0] -split '\|')[4]
  $vaultRpcSha = (($vaultPre -match '^preservation\|existing_finance_rpc_identity\|PASS\|')[0] -split '\|')[4]
  Write-Output "Vault 011 read-only preflight passed; data SHA-256=$vaultDataSha; Finance RPC SHA-256=$vaultRpcSha."
  & $psql @testArgs --single-transaction -f $migrationFiles[-2].FullName `
    -c "INSERT INTO supabase_migrations.schema_migrations VALUES ('202611270011','vault_core')"
  if ($LASTEXITCODE -ne 0) { throw 'Migration 011 failed to apply to the isolated local database.' }
  $vaultPost = Invoke-Vault011Verification 'post' $vaultDataSha $vaultRpcSha
  if ($vaultPost[-1] -notmatch '^overall\|migration_011\|PASS\|' -or @($vaultPost -match '\|FAIL\|').Count -gt 0) {
    $failed = ($vaultPost -match '\|FAIL\|' | ForEach-Object { ($_ -split '\|')[1] + '=' + (($_ -split '\|')[4]) }) -join ', '
    throw "Vault migration 011 postflight failed locally: $failed"
  }
  Write-Output 'Vault 011 read-only postflight passed: private bucket, Storage commit guard, schema, RLS, routine security and pre/post data fingerprints verified.'
  $vaultAssertions = Join-Path $root 'supabase/tests/vault_assertions.sql'
  & $psql @testArgs -f $vaultAssertions
  if ($LASTEXITCODE -ne 0) { throw 'Vault migration regression assertions failed.' }
  $vaultConcurrency = Join-Path $PSScriptRoot 'vault_concurrency_assertions.ps1'
  & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $vaultConcurrency -PsqlPath $psql -Port $port -Database $database
  if ($LASTEXITCODE -ne 0) { throw 'Vault concurrent quota reservation regression failed.' }
  Write-Output 'Vault migration 011 local PostgreSQL regression assertions passed.'
  & $psql @testArgs --single-transaction -f $migrationFiles[-1].FullName `
    -c "INSERT INTO supabase_migrations.schema_migrations VALUES ('202612020012','finance_statement_import')"
  if ($LASTEXITCODE -ne 0) { throw 'Draft migration 012 failed to apply to the isolated local database.' }
  $statementAssertions = Join-Path $root 'supabase/tests/statement_import_assertions.sql'
  & $psql @testArgs -f $statementAssertions
  if ($LASTEXITCODE -ne 0) { throw 'Statement Import migration 012 regression assertions failed.' }
  Write-Output 'Draft Statement Import migration 012 local PostgreSQL assertions passed.'
  Write-Output 'Local isolated Finance SQL tests passed.'
} finally {
  & $pgctl -D $cluster -m fast stop | Out-Null
  Remove-Item -LiteralPath $bootstrap -ErrorAction SilentlyContinue
  Remove-Item -LiteralPath $diagnosticOutput -ErrorAction SilentlyContinue
}
