function ConvertFrom-PsqlTlsDiagnosticOutput {
  [CmdletBinding()]
  param(
    [Parameter(Mandatory = $true)]
    [string]$Output
  )

  $probeRecord = [regex]::Match($Output, '(?m)^\s*(?<version>\d+(?:\.\d+)*)\|(?<server_tls>true|false|unknown)\s*$')
  if (-not $probeRecord.Success) {
    throw 'The server version and pg_stat_ssl result were not present in the psql output.'
  }

  $clientTlsRecord = [regex]::Match($Output, '(?im)^\s*SSL connection \(protocol:\s*(?<protocol>[^,)]+)')
  [pscustomobject]@{
    ServerVersion = $probeRecord.Groups['version'].Value
    ServerSideTls = $probeRecord.Groups['server_tls'].Value.ToLowerInvariant()
    ClientTls = $clientTlsRecord.Success
    Protocol = if ($clientTlsRecord.Success) { $clientTlsRecord.Groups['protocol'].Value.Trim() } else { 'unconfirmed' }
  }
}
