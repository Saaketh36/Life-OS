$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '..\scripts\postgres_tls_diagnostics.ps1')

$poolerTls = @'
17.4|false
You are connected to database "postgres" as user "postgres.projectref" on host "aws-1-region.pooler.supabase.com" at port "5432".
SSL connection (protocol: TLSv1.3, cipher: TLS_AES_256_GCM_SHA384, compression: off)
'@
$result = ConvertFrom-PsqlTlsDiagnosticOutput -Output $poolerTls
if ($result.ServerVersion -ne '17.4' -or $result.ServerSideTls -ne 'false' -or -not $result.ClientTls -or $result.Protocol -ne 'TLSv1.3') {
  throw 'Pooler TLS regression failed: client-side TLS must be independent from pg_stat_ssl.'
}

$directTls = "16.9|true`nSSL connection (protocol: TLSv1.2, cipher: ECDHE-RSA-AES256-GCM-SHA384)"
$directResult = ConvertFrom-PsqlTlsDiagnosticOutput -Output $directTls
if ($directResult.ServerSideTls -ne 'true' -or -not $directResult.ClientTls) {
  throw 'Direct PostgreSQL TLS regression failed.'
}

$plaintextClient = "17.4|false`nYou are connected to database postgres."
$plainResult = ConvertFrom-PsqlTlsDiagnosticOutput -Output $plaintextClient
if ($plainResult.ClientTls) {
  throw 'Unencrypted client connection must never be reported as TLS.'
}

$unknownUpstream = ConvertFrom-PsqlTlsDiagnosticOutput -Output "17.4|unknown`nSSL connection (protocol: TLSv1.3, cipher: TLS_AES_256_GCM_SHA384)"
if ($unknownUpstream.ServerSideTls -ne 'unknown' -or -not $unknownUpstream.ClientTls) {
  throw 'Unknown upstream TLS must remain separate from verified client TLS.'
}

$backupScript = Get-Content -LiteralPath (Join-Path $PSScriptRoot '..\scripts\backup_hosted_before_004_009.ps1') -Raw
foreach ($requiredText in @('$env:PGSSLMODE = ''verify-full''', '$env:PGSSLROOTCERT = $CaCertPath', "'-c','\conninfo'", 'PGGSSENCMODE')) {
  if (-not $backupScript.Contains($requiredText)) {
    throw "Backup connection security regression: required setting not found: $requiredText"
  }
}
if ($backupScript.Contains("`$env:PGSSLMODE = 'prefer'") -or $backupScript.Contains("`$env:PGSSLMODE = 'allow'")) {
  throw 'Plaintext fallback SSL modes must not be accepted.'
}
if (-not $backupScript.Contains("if (`$tlsDiagnostic.ServerSideTls -ne 'true')")) {
  throw 'A backup must remain blocked unless the server-side TLS leg is confirmed.'
}

$malformed = $false
try {
  ConvertFrom-PsqlTlsDiagnosticOutput -Output 'unexpected output' | Out-Null
} catch {
  $malformed = $true
}
if (-not $malformed) { throw 'Malformed probe output must fail closed.' }

Write-Output 'Backup TLS diagnostic regression tests passed.'
