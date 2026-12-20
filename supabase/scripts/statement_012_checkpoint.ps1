# Pure validation only. No connections or credentials.
# The application dump excludes managed Storage. Require every public
# table covered by the 011 data fingerprint, even when it has zero rows.
$statement012Tables = @(
  'profiles',
  'user_preferences',
  'finance_account_audit',
  'finance_accounts',
  'finance_budgets',
  'finance_categories',
  'finance_category_audit',
  'finance_goal_audit',
  'finance_goal_contributions',
  'finance_goals',
  'finance_operations',
  'finance_recurring',
  'finance_recurring_audit',
  'finance_recurring_executions',
  'finance_tags',
  'finance_transaction_audit',
  'finance_transaction_tags',
  'finance_transactions',
  'vault_key_envelopes',
  'vault_usage',
  'vault_settings',
  'vault_entries',
  'vault_folders',
  'vault_upload_reservations',
  'vault_audit'
)
function Assert-Statement012Archive([string[]]$Entries) {
  if (@($Entries -cmatch '^\d+; \d+ \d+ SCHEMA - private ').Count -ne 1) {
    throw 'Missing or duplicate private schema in backup.'
  }
  foreach ($table in $statement012Tables) {
    foreach ($kind in 'TABLE','TABLE DATA') {
      if (@($Entries -cmatch "^\d+; \d+ \d+ $kind public $table ").Count -ne 1) {
        throw "Missing or duplicate $kind for public.$table in backup."
      }
    }
  }
}

function Read-Statement012Digest {
  param([string[]]$Lines, [string]$Baseline)
  $results = @($Lines | Where-Object { $_ -match '^(PASS|FAIL)\|' })
  if ($results.Count -ne 1 -or $results[0] -cnotmatch '^PASS\|([0-9a-f]{64})\|none$') {
    throw 'Statement import check failed or returned an incomplete result. Stop before applying any migration.'
  }
  $digest = $Matches[1]
  if ($Baseline -and $digest -cne $Baseline) { throw 'Statement import data fingerprint mismatch.' }
  return $digest
}

function Assert-Statement012Checkpoint {
  param($Checkpoint, [string]$ProjectRef, [string]$CandidateSha, [string]$VerifierSha)
  if ($Checkpoint -isnot [pscustomobject] -or $ProjectRef -cne 'ifyauujemdbwyybemkhw' -or
      $Checkpoint.projectRef -isnot [string] -or $Checkpoint.projectRef -cne $ProjectRef -or
      $Checkpoint.migration -isnot [string] -or $Checkpoint.migration -cne '012') {
    throw 'Expected a migration 012 checkpoint from the linked LifeOS project.'
  }
  foreach ($field in 'dataSha','backupSha','candidateSha','verifierSha') {
    if ($Checkpoint.$field -isnot [string] -or $Checkpoint.$field -cnotmatch '^[a-fA-F0-9]{64}$') {
      throw 'Incomplete migration 012 checkpoint.'
    }
  }
  if ($Checkpoint.candidateSha -ne $CandidateSha -or $Checkpoint.verifierSha -ne $VerifierSha) {
    throw 'Migration 012 SQL or verifier changed since preflight.'
  }
}
