param(
  [switch]$DiagnosticOnly,
  [string]$CaCertPath,
  [switch]$BeforeMigration010,
  [string]$VerifyMigration010Snapshot,
  [switch]$BeforeVault011,
  [string]$VerifyVault011Snapshot,
  [switch]$BeforeStatement012,
  [string]$VerifyStatement012Snapshot,
  [switch]$UseLinkedDirectHost,
  [switch]$UseLinkedSessionPooler,
  [switch]$CheckPrerequisitesOnly
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'postgres_tls_diagnostics.ps1')
$postMigration010 = -not [string]::IsNullOrWhiteSpace($VerifyMigration010Snapshot)
$migration010 = $BeforeMigration010 -or $postMigration010
$postVault011 = -not [string]::IsNullOrWhiteSpace($VerifyVault011Snapshot)
$vault011 = $BeforeVault011 -or $postVault011
$postStatement012 = -not [string]::IsNullOrWhiteSpace($VerifyStatement012Snapshot)
$statement012 = $BeforeStatement012 -or $postStatement012
if ($UseLinkedSessionPooler -and ($UseLinkedDirectHost -or -not $statement012)) {
  throw 'Choose only the session pooler for a statement import checkpoint.'
}
if ($UseLinkedDirectHost -and -not $statement012) {
  throw 'The linked direct host option requires a statement import checkpoint.'
}
$releaseModeCount = @(@($BeforeMigration010,$postMigration010,$BeforeVault011,$postVault011,$BeforeStatement012,$postStatement012) | Where-Object { [bool]$_ }).Count
if ($releaseModeCount -gt 1 -or ($DiagnosticOnly -and $releaseModeCount -gt 0)) {
  throw 'Choose one diagnostic or one preflight or postflight mode for 010, 011 or 012.'
}
$releaseCheckpoint = $migration010 -or $vault011 -or $statement012
$postRelease = $postMigration010 -or $postVault011 -or $postStatement012
$releaseLabel = if ($statement012) { 'Statement import 012' } elseif ($vault011) { 'Vault migration 011' } else { 'migration 010' }
$releaseNumber = if ($statement012) { '012' } elseif ($vault011) { '011' } else { '010' }
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path.TrimEnd('\')
if ($releaseCheckpoint) {
  $refPath = Join-Path $repoRoot 'supabase\.temp\project-ref'
  if (-not (Test-Path -LiteralPath $refPath -PathType Leaf)) { throw 'Supabase project is not linked in this checkout.' }
  $linkedRef = (Get-Content -LiteralPath $refPath -Raw).Trim()
  if ($linkedRef -cnotmatch '^[a-z0-9]{20}$') { throw 'The linked Supabase project reference is invalid.' }
  $verificationSql = if ($statement012) {
    if ($linkedRef -cne 'ifyauujemdbwyybemkhw') { throw 'Unexpected project for 012.' }
    . (Join-Path $PSScriptRoot 'statement_012_checkpoint.ps1')
    $candidate = Join-Path $repoRoot 'supabase/migrations/202612020012_finance_statement_import.sql'
    $candidateSha = (Get-FileHash -LiteralPath $candidate -Algorithm SHA256).Hash
    Join-Path $repoRoot 'supabase/tests/hosted_statement_012_checks_readonly.sql'
  } elseif ($vault011) {
    Join-Path $repoRoot 'supabase\tests\hosted_vault_011_checks_readonly.sql'
  } else { Join-Path $repoRoot 'supabase\tests\hosted_migration_010_checks_readonly.sql' }
  if (-not (Test-Path -LiteralPath $verificationSql -PathType Leaf)) { throw "$releaseLabel verification SQL is missing." }
  $migrationArchiveName = "LifeOS-public-private-pre-$releaseNumber.dump"
  if ($statement012) { $verifierSha = (Get-FileHash -LiteralPath $verificationSql -Algorithm SHA256).Hash }
  $baselineData = ''
  $baselineRpc = ''
  $verificationPhase = 'pre'
  if ($postRelease) {
    $requestedCheckpoint = if ($statement012) { $VerifyStatement012Snapshot } elseif ($vault011) { $VerifyVault011Snapshot } else { $VerifyMigration010Snapshot }
    $checkpointPath = (Resolve-Path -LiteralPath $requestedCheckpoint).Path
    $checkpoint = Get-Content -LiteralPath $checkpointPath -Raw | ConvertFrom-Json
    if ($statement012) {
      Assert-Statement012Checkpoint $checkpoint $linkedRef $candidateSha $verifierSha
    } elseif ($checkpoint.projectRef -cne $linkedRef -or $checkpoint.dataSha -cnotmatch '^[a-f0-9]{64}$' -or
        $checkpoint.rpcSha -cnotmatch '^[a-f0-9]{64}$' -or $checkpoint.backupSha -notmatch '^[a-f0-9]{64}$' -or
        ($vault011 -and $checkpoint.migration -cne '011') -or
        ($migration010 -and $checkpoint.migration -and $checkpoint.migration -cne '010')) {
      throw "The $releaseLabel checkpoint is invalid or belongs to a different Supabase project/migration."
    }
    $savedArchive = Join-Path (Split-Path -Parent $checkpointPath) $migrationArchiveName
    if ((Get-FileHash -LiteralPath $savedArchive -Algorithm SHA256).Hash -ne $checkpoint.backupSha) {
      throw "The pre-migration $releaseNumber archive checksum no longer matches the checkpoint."
    }
    $baselineData = $checkpoint.dataSha
    if (-not $statement012) { $baselineRpc = $checkpoint.rpcSha }
    $verificationPhase = 'post'
  }
}

# Discover a complete native client-tool set. Prefer the newest installed major
# so the same script can run after installing command-line tools for a newer host.
$pgRoot = 'C:\Program Files\PostgreSQL'
$clientSets = @()
$clientDirectories = @(Get-ChildItem -LiteralPath $pgRoot -Directory -ErrorAction SilentlyContinue)
if ($statement012 -and $env:LOCALAPPDATA) {
  $portable = Join-Path $env:LOCALAPPDATA 'LifeOS\tools\postgresql-17'
  if (Test-Path -LiteralPath $portable -PathType Container) {
    $clientDirectories += Get-Item -LiteralPath $portable
  }
}
if ($clientDirectories.Count) {
  foreach ($directory in $clientDirectories) {
    $candidateBin = Join-Path $directory.FullName 'bin'
    $candidatePsql = Join-Path $candidateBin 'psql.exe'
    $candidateDump = Join-Path $candidateBin 'pg_dump.exe'
    $candidateRestore = Join-Path $candidateBin 'pg_restore.exe'
    if ((Test-Path -LiteralPath $candidatePsql) -and (Test-Path -LiteralPath $candidateDump) -and (Test-Path -LiteralPath $candidateRestore)) {
      $candidateVersion = (& $candidateDump --version | Out-String).Trim()
      $candidateMatch = [regex]::Match($candidateVersion,'PostgreSQL\)\s+(\d+)\.(\d+)')
      if ($candidateMatch.Success) {
        $clientSets += [pscustomobject]@{
          Major = [int]$candidateMatch.Groups[1].Value
          Minor = [int]$candidateMatch.Groups[2].Value
          Bin = $candidateBin
          Version = $candidateVersion
        }
      }
    }
  }
}
if ($clientSets.Count -eq 0) { throw "No complete psql/pg_dump/pg_restore set was found in the configured client directories." }
if ($releaseCheckpoint) {
  $clientSets = @($clientSets | Where-Object Major -eq 17)
  if ($clientSets.Count -eq 0) { throw "$releaseLabel release checks require the existing PostgreSQL 17 client tools." }
}
$selectedClient = $clientSets | Sort-Object Major,Minor -Descending | Select-Object -First 1
$pgBin = $selectedClient.Bin
$psql = Join-Path $pgBin 'psql.exe'
$pgDump = Join-Path $pgBin 'pg_dump.exe'
$pgRestore = Join-Path $pgBin 'pg_restore.exe'
$icacls = Join-Path $env:WINDIR 'System32\icacls.exe'

foreach ($tool in @($psql,$pgDump,$pgRestore)) {
  if (-not (Test-Path -LiteralPath $tool)) { throw "Required PostgreSQL client is missing: $tool" }
}
if (-not $DiagnosticOnly -and -not (Test-Path -LiteralPath $icacls)) {
  throw "Windows ACL tool is missing: $icacls"
}
if ([string]::IsNullOrWhiteSpace($env:LOCALAPPDATA) -and -not $DiagnosticOnly) {
  throw 'LOCALAPPDATA is unavailable; no backup path can be secured.'
}

if ([string]::IsNullOrWhiteSpace($CaCertPath)) {
  if ([string]::IsNullOrWhiteSpace($env:LOCALAPPDATA)) {
    throw 'LOCALAPPDATA is unavailable. Pass -CaCertPath with the official Supabase CA certificate path.'
  }
  $CaCertPath = Join-Path $env:LOCALAPPDATA 'LifeOS\certs\supabase-ca.crt'
}
if (-not (Test-Path -LiteralPath $CaCertPath -PathType Leaf)) {
  throw "Official Supabase CA certificate not found at '$CaCertPath'. Download the project's CA certificate from Supabase Dashboard > Database > Settings > SSL Configuration and save it there, or pass -CaCertPath. No database connection or backup was started."
}
$CaCertPath = (Resolve-Path -LiteralPath $CaCertPath).Path
$caContents = Get-Content -LiteralPath $CaCertPath -Raw
if ($caContents -notmatch '-----BEGIN CERTIFICATE-----' -or $caContents -notmatch '-----END CERTIFICATE-----') {
  throw 'The CA file is not a PEM certificate. Use the official Supabase CA certificate download. No connection or backup was started.'
}
if ($UseLinkedSessionPooler) {
  $poolerFile = Join-Path $repoRoot 'supabase/.temp/pooler-url'
  $poolerHost = ([uri](Get-Content -LiteralPath $poolerFile -Raw).Trim()).Host
  if ($poolerHost -notmatch '^aws-[0-9]+-[a-z0-9-]+\.pooler\.supabase\.com$') {
    throw 'Unexpected linked session pooler host.'
  }
}
if ($statement012 -or $CheckPrerequisitesOnly) {
  foreach ($tool in @($psql,$pgDump,$pgRestore)) {
    $info = & $tool --version
    if ($LASTEXITCODE -ne 0 -or $info -notmatch 'PostgreSQL\)\s+(\d+)\.(\d+)' -or
        [int]$Matches[1] -ne $selectedClient.Major -or [int]$Matches[2] -ne $selectedClient.Minor) {
      throw 'PostgreSQL clients must report matching versions.'
    }
    if ($CheckPrerequisitesOnly) { Write-Output $info }
  }
}
if ($CheckPrerequisitesOnly) {
  Write-Output 'Local prerequisites passed. No database connection attempted.'
  return
}
if ([Console]::IsInputRedirected) {
  throw 'Run this script from an interactive Windows PowerShell console so libpq can prompt for the password without echoing it.'
}

if ($UseLinkedSessionPooler) {
  $dbHost = $poolerHost
  $dbUser = "postgres.$linkedRef"
  $dbName = 'postgres'
} elseif ($UseLinkedDirectHost) {
  $dbHost = "db.$linkedRef.supabase.co"
  $dbUser = 'postgres'
  $dbName = 'postgres'
} else {
  $dbHost = (Read-Host 'Enter only the Supabase database hostname from Database Settings (direct host or session pooler; do not paste a URI)').Trim()
  $dbUser = (Read-Host 'Database username from Database Settings (direct: postgres; session pooler: use the displayed pooler username)').Trim()
  $dbName = (Read-Host 'Database name [postgres]').Trim()
  if ([string]::IsNullOrWhiteSpace($dbName)) { $dbName = 'postgres' }
}
$dbPort = 5432

if ([string]::IsNullOrWhiteSpace($dbHost) -or [string]::IsNullOrWhiteSpace($dbUser)) {
  throw 'Hostname and username are required.'
}
if ($dbHost -match '://' -or $dbHost -match '[\s/@?#]' -or $dbHost -match ':\d+$') {
  throw 'Enter the hostname field only, without a URI, username, password, database path, or port. Port 5432 is used.'
}
if ($dbName -match '[\s/@?#]') { throw 'Database name must be a single name; Supabase normally uses postgres.' }
$isSupabasePooler = $dbHost -match '(?i)(^|\.)pooler\.supabase\.com$'
if ($releaseCheckpoint) {
  $directMatch = $dbHost -eq "db.$linkedRef.supabase.co" -and $dbUser -ceq 'postgres'
  $poolerMatch = $isSupabasePooler -and $dbUser -ceq "postgres.$linkedRef"
  if ($dbName -cne 'postgres' -or -not ($directMatch -or $poolerMatch)) {
    throw 'The entered database connection does not match the linked Supabase project.'
  }
}

# Do not pass passwords through the environment, a connection URI, or arguments.
# The native clients prompt securely. verify-full requires TLS and validates both
# the downloaded CA chain and the entered endpoint hostname; there is no fallback.
$env:PGSSLMODE = 'verify-full'
$env:PGSSLROOTCERT = $CaCertPath
$env:PGGSSENCMODE = 'disable'
$env:PGCONNECT_TIMEOUT = '15'
Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue

Write-Output 'Checking hostname resolution...'
try {
  Resolve-DnsName -Name $dbHost -ErrorAction Stop | Out-Null
} catch {
  throw "DNS failure: the Supabase hostname did not resolve. Check the hostname field. Detail: $($_.Exception.Message)"
}
Write-Output 'DNS: passed.'

if (Get-Command Test-NetConnection -ErrorAction SilentlyContinue) {
  Write-Output "Checking TCP port $dbPort..."
  try {
    $tcpOk = Test-NetConnection -ComputerName $dbHost -Port $dbPort -InformationLevel Quiet -WarningAction SilentlyContinue
  } catch {
    throw "Network precheck failed on TCP $dbPort. Check the session-pooler/direct endpoint and network access. Detail: $($_.Exception.Message)"
  }
  if (-not $tcpOk) {
    throw "Network failure: TCP $dbPort is unreachable. No password was requested and no backup was started. For an IPv4-restricted network, use the Supabase Session Pooler hostname and its displayed username."
  }
  Write-Output "TCP ${dbPort}: passed."
} else {
  Write-Warning 'Test-NetConnection is unavailable; the interactive PostgreSQL connection will perform the network check.'
}

$connectionArgs = @('--host',$dbHost,'--port',[string]$dbPort,'--username',$dbUser,'--dbname',$dbName,'--password')
$versionSql = "select current_setting('server_version') || '|' || coalesce((select ssl::text from pg_catalog.pg_stat_ssl where pid=pg_backend_pid()),'unknown')"
Write-Output 'Opening a verify-full TLS connection. Enter the database password at the native prompt; input is not echoed or saved.'

# Keep native stderr attached to the interactive console. This preserves both
# libpq's hidden password prompt and the original PostgreSQL/DNS/SSL error text.
$savedErrorActionPreference = $ErrorActionPreference
try {
  $ErrorActionPreference = 'Continue'
  # \conninfo reports the client-side transport. pg_stat_ssl is kept as a
  # separate server-side observation because on Supabase Session Pooler it
  # describes pooler-to-PostgreSQL TLS, not client-to-pooler TLS.
  $psqlArgs = @('-X','-q','-A','-t','-F','|','-v','ON_ERROR_STOP=1') + $connectionArgs + @('-c',$versionSql,'-c','\conninfo')
  if ($statement012) {
    $psqlArgs += @('-v',"phase=$verificationPhase",'-v',"baseline_data=$baselineData",'-f',$verificationSql)
  } elseif ($migration010) {
    $psqlArgs += @('-v',"phase=$verificationPhase",'-v',"baseline_data=$baselineData",'-v',"baseline_rpc=$baselineRpc",'-f',$verificationSql)
  } elseif ($vault011) {
    $psqlArgs += @('-v',"phase=$verificationPhase",'-v',"baseline_data=$baselineData",'-v',"baseline_rpcs=$baselineRpc",'-f',$verificationSql)
  }
  $probe = & $psql @psqlArgs
  $psqlExitCode = $LASTEXITCODE
} finally {
  $ErrorActionPreference = $savedErrorActionPreference
}

if ($psqlExitCode -ne 0) {
  Write-Output "psql exited with code $psqlExitCode. The native PostgreSQL diagnostic above has been preserved."
  Write-Output 'Interpret it as follows: password/role errors = authentication or username; SSL/TLS/certificate errors = SSL setup; database does not exist = database name; timeout/refused = network; unresolved hostname = DNS.'
  throw 'Hosted PostgreSQL connection or read-only verification failed; no backup was started.'
}

$probeText = (@($probe) -join [Environment]::NewLine).Trim()
try {
  $tlsDiagnostic = ConvertFrom-PsqlTlsDiagnosticOutput -Output $probeText
} catch {
  throw "PostgreSQL connected but TLS/version status could not be verified from native psql output. No backup was started. $($_.Exception.Message)"
}
if (-not $tlsDiagnostic.ClientTls) {
  throw 'Client-to-endpoint TLS was not reported by psql \conninfo. The verify-full connection is required; no backup was started.'
}
$serverVersion = $tlsDiagnostic.ServerVersion
Write-Output "Client-to-endpoint TLS: confirmed by psql \conninfo ($($tlsDiagnostic.Protocol)); sslmode=verify-full validated the CA and hostname."
if ($isSupabasePooler) {
  if ($tlsDiagnostic.ServerSideTls -eq 'true') {
    Write-Output 'Pooler-to-PostgreSQL TLS (pg_stat_ssl): enabled.'
  } elseif ($tlsDiagnostic.ServerSideTls -eq 'false') {
    Write-Warning 'Pooler-to-PostgreSQL TLS (pg_stat_ssl): not enabled/reported. Client-to-pooler TLS is verified, but transport on the pooler-to-database leg is not end-to-end encrypted. Supabase SSL Enforcement controls that leg.'
  } else {
    Write-Warning 'Pooler-to-PostgreSQL TLS (pg_stat_ssl): unknown. Client-to-pooler TLS is verified, but the upstream leg could not be confirmed.'
  }
} else {
  Write-Output "PostgreSQL server-side TLS (pg_stat_ssl): $($tlsDiagnostic.ServerSideTls). For a direct connection this is the same client/server TLS leg, corroborating psql \conninfo."
}

$versionToken = ($serverVersion -split '\s+')[0]
if ($versionToken -notmatch '^\d+(\.\d+)*$') { throw "Could not parse hosted PostgreSQL version '$serverVersion'; no backup was started." }
$serverMajor = [int](($versionToken -split '\.')[0])
$clientVersion = $selectedClient.Version
$clientMajorMatch = [regex]::Match($clientVersion,'PostgreSQL\)\s+(\d+)')
if (-not $clientMajorMatch.Success) { throw "Could not read pg_dump version: $clientVersion" }
$clientMajor = [int]$clientMajorMatch.Groups[1].Value
Write-Output "Connection: passed; client TLS: verified; database: $dbName; port: $dbPort."
Write-Output "Hosted PostgreSQL major: $serverMajor; local pg_dump major: $clientMajor."
Write-Output "Native client tools: $clientVersion ($pgBin)."
if ($serverMajor -gt $clientMajor) {
  throw "Version mismatch: hosted PostgreSQL $serverMajor is newer than pg_dump $clientMajor. No backup was started. Install only matching/newer PostgreSQL Command Line Tools, then retry."
}

if ($DiagnosticOnly) {
  Write-Output 'Client TLS and hostname verification passed. No dump or database write was performed.'
  if ($tlsDiagnostic.ServerSideTls -eq 'true') {
    Write-Output 'TLS diagnostic passed for both observed legs; a backup may proceed after the remaining checks.'
  } elseif ($isSupabasePooler) {
    Write-Output 'BACKUP ELIGIBILITY: BLOCKED. End-to-end TLS requires Supabase SSL Enforcement for the pooler-to-PostgreSQL leg.'
  } else {
    Write-Output 'BACKUP ELIGIBILITY: BLOCKED. PostgreSQL server-side TLS was not confirmed.'
  }
  return
}

if ($tlsDiagnostic.ServerSideTls -ne 'true') {
  if ($isSupabasePooler) {
    throw 'Client-to-pooler TLS is verified, but pooler-to-PostgreSQL TLS is not. No backup was started. Enable Supabase SSL Enforcement only after reviewing its connection interruption impact, then rerun.'
  }
  throw 'Client TLS is verified, but PostgreSQL server-side TLS was not. No backup was started.'
}

if ($statement012) {
  $statementDigest = Read-Statement012Digest -Lines $probe -Baseline $baselineData
  if ($postRelease) {
    Write-Output 'Statement import 012 POST-CHECK passed. Application fingerprint and Finance contracts match.'
    return
  }
  Write-Output "Statement import 012 PRE-CHECK passed. Candidate SHA-256 $candidateSha"
} elseif ($releaseCheckpoint) {
  $report = @($probe | Where-Object { $_ -match '^[a-z_]+\|[a-z_0-9]+\|(PASS|FAIL)\|' } |
    ConvertFrom-Csv -Delimiter '|' -Header CheckGroup,CheckName,Status,Expected,Actual,Details)
  $report | Select-Object CheckGroup,CheckName,Status,Details | Format-Table -AutoSize | Out-Host
  if ($vault011) {
    $storageInventory = $report | Where-Object { $_.CheckGroup -eq 'storage' -and $_.CheckName -eq 'project_storage_headroom' } |
      Select-Object -First 1
    if ($storageInventory.Actual -match '^bytes=\d+ objects=\d+ unverifiable=\d+$') {
      Write-Output "Project Storage inventory: $($storageInventory.Actual)"
    }
  }
  $expectedRows = if ($vault011) { 17 } else { 14 }
  $overallName = if ($vault011) { 'migration_011' } else { 'migration_010' }
  $dataCheckName = if ($vault011) { 'profiles_and_finance_rows' } else { 'finance_rows' }
  $rpcCheckName = if ($vault011) { 'existing_finance_rpc_identity' } else { 'rpc_identity_and_grants' }
  $overall = @($report | Where-Object { $_.CheckGroup -eq 'overall' -and $_.CheckName -eq $overallName })
  $dataSha = @($report | Where-Object { $_.CheckGroup -eq 'preservation' -and $_.CheckName -eq $dataCheckName })
  $rpcSha = @($report | Where-Object { $_.CheckGroup -eq 'preservation' -and $_.CheckName -eq $rpcCheckName })
  if ($report.Count -ne $expectedRows -or $overall.Count -ne 1 -or $dataSha.Count -ne 1 -or $rpcSha.Count -ne 1 -or
      $dataSha[0].Actual -cnotmatch '^[a-f0-9]{64}$' -or $rpcSha[0].Actual -cnotmatch '^[a-f0-9]{64}$' -or
      @($report | Where-Object Status -ne 'PASS').Count -ne 0) {
    throw "$releaseLabel $verificationPhase verification failed. Review the reported checks."
  }
  if ($postRelease) {
    Write-Output "$releaseLabel POST-CHECK: PASS. Protected application data and existing Finance RPC identity match the saved checkpoint."
    return
  }
  Write-Output "$releaseLabel PRE-CHECK: PASS. Creating the secure pre-migration archive."
}

$backupRoot = Join-Path $env:LOCALAPPDATA 'LifeOS\backups'
$runId = (Get-Date).ToUniversalTime().ToString('yyyyMMdd-HHmmss') + '-' + [guid]::NewGuid().ToString('N').Substring(0,8)
$backupDir = Join-Path $backupRoot $runId
New-Item -ItemType Directory -Path $backupDir -Force | Out-Null
$backupDirFull = [System.IO.Path]::GetFullPath($backupDir).TrimEnd('\')
if ($backupDirFull.StartsWith($repoRoot,[System.StringComparison]::OrdinalIgnoreCase)) {
  throw 'Backup path unexpectedly resolves inside the project repository.'
}

# Restrict this unique folder to the current Windows user. Child archive and
# checksum files inherit this ACL; no other principal is granted access here.
$identity = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
& $icacls $backupDirFull /inheritance:r /grant:r "$($identity):(OI)(CI)F" | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Could not restrict the backup folder to the current Windows user; no dump was started.' }

$archiveName = if ($BeforeMigration010 -or $BeforeVault011 -or $BeforeStatement012) { $migrationArchiveName } else { 'LifeOS-public-private-pre-004-009.dump' }
$archivePath = Join-Path $backupDirFull $archiveName
$manifestPath = "$archivePath.sha256"
Write-Output "Writing the public/private application-schema backup outside the repository: $archivePath"
Write-Output 'The archive contains financial application data; keep it local and private.'
Write-Output "Enter the database password again at pg_dump's native prompt; it is not stored."

$savedErrorActionPreference = $ErrorActionPreference
try {
  $ErrorActionPreference = 'Continue'
  $dumpArgs = $connectionArgs + @('--format=custom','--schema=public','--schema=private','--file',$archivePath)
  & $pgDump @dumpArgs
  $dumpExitCode = $LASTEXITCODE
} finally {
  $ErrorActionPreference = $savedErrorActionPreference
}
if ($dumpExitCode -ne 0) {
  Remove-Item -LiteralPath $archivePath -Force -ErrorAction SilentlyContinue
  throw "pg_dump failed with exit code $dumpExitCode; its native error was shown above. The partial archive was removed; do not apply migrations."
}

if (-not (Test-Path -LiteralPath $archivePath) -or (Get-Item -LiteralPath $archivePath).Length -le 0) {
  throw 'The dump archive is missing or empty; do not apply migrations.'
}

$toc = @(& $pgRestore --list $archivePath)
if ($LASTEXITCODE -ne 0 -or $toc.Count -lt 2) { throw 'pg_restore could not read the archive table of contents; do not apply migrations.' }

if ($statement012) { Assert-Statement012Archive $toc }

# Read/decompress the complete archive while streaming generated SQL to the
# null sink. This creates no extra plaintext data file and makes no DB changes.
& $pgRestore --exit-on-error --file - $archivePath 1>$null
if ($LASTEXITCODE -ne 0) { throw 'Full archive read/decompression verification failed; do not apply migrations.' }

$archiveHash = (Get-FileHash -LiteralPath $archivePath -Algorithm SHA256).Hash
$archiveLength = (Get-Item -LiteralPath $archivePath).Length
Set-Content -LiteralPath $manifestPath -Value "$archiveHash  $(Split-Path -Leaf $archivePath)" -Encoding ascii
$manifestHash = ((Get-Content -LiteralPath $manifestPath -Raw) -split '\s+')[0]
if ($manifestHash -ne $archiveHash) { throw 'SHA-256 manifest verification failed; do not apply migrations.' }

Write-Output 'BACKUP VERIFIED. No database writes were performed.'
Write-Output "Server version: $serverVersion"
Write-Output "Archive bytes: $archiveLength"
Write-Output "SHA-256: $archiveHash"
Write-Output "Private archive path: $archivePath"
Write-Output "Checksum path: $manifestPath"
if ($BeforeMigration010 -or $BeforeVault011 -or $BeforeStatement012) {
  $checkpointFileName = if ($BeforeStatement012) { 'statement-012-checkpoint.json' } elseif ($BeforeVault011) { 'vault-011-checkpoint.json' } else { 'migration-010-checkpoint.json' }
  $checkpointPath = Join-Path $backupDirFull $checkpointFileName
  $record = [ordered]@{
    projectRef = $linkedRef
    migration = $releaseNumber
    backupSha = $archiveHash
  }
  if ($BeforeStatement012) {
    $record.dataSha = $statementDigest
    $record.candidateSha = $candidateSha
    $record.verifierSha = $verifierSha
    Assert-Statement012Checkpoint ([pscustomobject]$record) $linkedRef $candidateSha $verifierSha
  } else {
    $record.dataSha = $dataSha[0].Actual
    $record.rpcSha = $rpcSha[0].Actual
  }
  $record | ConvertTo-Json | Set-Content -LiteralPath $checkpointPath -Encoding ascii
  Write-Output "$releaseLabel checkpoint path: $checkpointPath"
}
