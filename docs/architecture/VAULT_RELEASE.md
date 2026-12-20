# LifeOS Digital Vault release runbook

**14 December 2026 · OnePlus 13R, preview 78dbac37** · The owner verified biometric unlock after enabling it. The 769-byte PDF transferred from Android to web and the 752-byte JPEG from web to Android. Both exports matched the reference SHA-256. An Android secure note appeared on the web. Exact hosted Unicode content was not separately confirmed. Project inventory started and ended at zero bytes, zero objects and zero unverifiable sizes. The intermediate 1,577 bytes matched the two remaining test documents, which the owner then deleted through LifeOS. No direct Storage deletions or account reset. See the [runtime report](ANDROID_RUNTIME_TEST_REPORT.md).

**13 December 2026 update** · Internal Android preview 6f702a53 is installed and verified on OnePlus 13R. Setup succeeded through the server save and one-time key display. Do not repeat setup on the initialized account. Older build and quota notes below are historical. See [device evidence](VAULT_BUGS.md). Migration 012 remains a local draft outside this Vault deployment.

Use this runbook for production migration `202611270011_vault_core.sql` and the first post-audit Android preview APK. Record the migration SHA-256, client build or bundle identifier, date, and result of each gate. Record `Blocked` when a required check cannot be performed. Use synthetic documents and notes until hosted and runtime tests pass.

The intended production project is `ifyauujemdbwyybemkhw`. On 2 December 2026, the owner reported migration 011 deployed and the TLS-verified read-only postcheck passed. A current read-only Supabase CLI migration-history check confirms remote and local history match for 001–011; there are no pending migrations. Do not rerun the deployment command below.

Stage A and B are complete. The owner confirmed the Free plan, 0.028 GB database, 0 GB Storage, 0.001 GB egress, 0 GB cached egress, 2 MAU, 0 Edge Function invocations, and no overage billing. The owner-run TLS backup helper reported `BACKUP VERIFIED`; the archive and checkpoint were independently checked at `C:\Users\saake\AppData\Local\LifeOS\backups\20261202-091013-77e83aca`. The archive is 152,803 bytes with SHA-256 `559111E469F1CF449BA3C4CBD99C86197EB0E86756165A698B966FC015249181`. The saved Finance/profile and Finance-RPC fingerprints were checked against the pre-deployment checkpoint. The owner reports the Stage C postcheck passed, including data/RPC preservation and Storage inventory (`0` bytes, `0` objects, `0` unverifiable objects). No Finance/profile baseline refresh was required. Migration 011 SHA-256: `029A14BE1EC19003EA9AEDDE56D90128B7DBC1423F1744EDA53C06E33FCCCCC2`. Migrations 001–011 are immutable; corrections require migration 012 or later.

The supplementary Supabase CLI read-only query used `supabase_read_only_user`, which lacks `TRIGGER` privilege on `storage.objects`; that role-specific check cannot validate the migration role's trigger grant. This did not replace or invalidate the owner-run preflight. The backup helper requires all 17 preflight report rows to pass before it writes the archive/checkpoint; the owner-confirmed `BACKUP VERIFIED` result and verified checkpoint establish that the owner preflight passed. Its console transcript was not saved separately.

## Stage A — Read-only checks, secure backup and migration dry-run

1. Confirm in the Supabase dashboard that this is the intended Free-plan project. Record database usage, Storage usage, cached and uncached egress, and billing/overage status. The application enforces an 800,000,000-byte project Storage budget using object metadata and reservations; provider usage is authoritative. Stop if the plan, usable capacity, or zero-billing status cannot be confirmed.
2. Confirm the migration history and dry-run against the linked project. The history must match 001–010, and the dry-run must list only migration 011.
3. Use the linked checkout, Windows PowerShell 5.1, the installed PostgreSQL 17 command-line tools, and the official project CA. Save the CA outside the checkout at `%LOCALAPPDATA%\LifeOS\certs\supabase-ca.crt`. Use the direct or Session Pooler endpoint on port 5432 and enter the database password only at the native hidden prompt. The helper verifies the endpoint hostname and CA and requires database-side TLS. If upstream pooler TLS is not confirmed, use the direct endpoint where reachable or resolve the TLS setting in a separate owner-approved window.
4. Pause Finance and profile writes through the postcheck, including recurring runs and edits from other sessions. The read-only verifier compares preflight profile/Finance data and Finance RPC fingerprints with postflight state. Writes during this window invalidate that comparison.

Check current EAS Free-plan usage, active preview builds, and preview variable presence. This command prints variable names and presence only; it does not print values.

```powershell
Set-Location C:\Projects\LifeOS\apps\client
eas account:usage mandava_saak --non-interactive
eas build:list --platform android --build-profile preview --limit 10 --non-interactive
$vaultPreview = (eas env:list preview --format short | Out-String)
if ($LASTEXITCODE -ne 0) { throw 'EAS preview environment could not be checked.' }
foreach ($variable in 'EXPO_PUBLIC_SUPABASE_URL','EXPO_PUBLIC_SUPABASE_ANON_KEY') {
  if ($vaultPreview -notmatch [regex]::Escape($variable)) { throw "Missing EAS preview variable: $variable" }
  "$variable present"
}
Remove-Variable vaultPreview
```

Verify the project link, candidate hash, and remote migration history:

```powershell
Set-Location C:\Projects\LifeOS
$vaultProjectRef = 'ifyauujemdbwyybemkhw'
$vaultLink = '.\supabase\.temp\project-ref'
if (-not (Test-Path -LiteralPath $vaultLink -PathType Leaf)) { throw 'Use the linked LifeOS checkout.' }
if ((Get-Content -LiteralPath $vaultLink -Raw).Trim() -cne $vaultProjectRef) { throw 'The linked project does not match LifeOS.' }
$vault011 = (Resolve-Path .\supabase\migrations\202611270011_vault_core.sql).Path
$vault011Sha = (Get-FileHash -LiteralPath $vault011 -Algorithm SHA256).Hash
"Migration 011 SHA-256 $vault011Sha"
npx --yes supabase@3.4.0 migration list --remote
if ($LASTEXITCODE -ne 0) { throw 'Remote migration history check failed.' }
npx --yes supabase@3.4.0 db push --remote --dry-run --skip-vault
if ($LASTEXITCODE -ne 0) { throw 'Vault migration dry run failed.' }
```

Run the existing backup helper in preflight mode. It uses the [read-only Vault verifier](../../supabase/tests/hosted_vault_011_checks_readonly.sql) with required `psql` variables, verifies that migration history is exactly 001–010, checks that 011 is absent, and reports the object-size subtotal before taking the application-schema backup.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\supabase\scripts\backup_hosted_before_004_009.ps1 -BeforeVault011
if ($LASTEXITCODE -ne 0) { throw 'Vault preflight or backup failed.' }
```

Require `Vault migration 011 PRE-CHECK: PASS`, `Project Storage inventory` with zero unverifiable sizes, `BACKUP VERIFIED`, and the printed `vault-011-checkpoint.json` path. Compare the reported Storage subtotal with the dashboard and investigate unexplained differences. The `storage_commit_guard` check verifies permission to install the required Storage metadata trigger. Retain the checkpoint, `LifeOS-public-private-pre-011.dump`, and checksum manifest together in the restricted backup directory outside the repository. The PostgreSQL custom archive contains the application `public` and `private` schemas, not Supabase Auth data or Storage payloads. The helper checks the archive table of contents, fully reads/decompresses the archive, and verifies its SHA-256. Keep it on encrypted local storage with the user-only ACL. Exercise the separate encrypted Vault backup/restore workflow before storing real documents. [Supabase managed-schema trigger permissions](https://supabase.com/changelog/34270-restricting-access-on-auth-storage-and-realtime-schemas-on-april-21-2025)

The `--skip-vault` flag skips updates to Supabase Vault secrets from CLI configuration. LifeOS Digital Vault is installed by the SQL migration. [Supabase CLI db push reference](https://supabase.com/docs/reference/cli/supabase-db-push)

Do not continue if the dashboard capacity, backup, migration history, dry-run, or Finance-write pause is incomplete. If the maintenance window closes or writes resume, rerun the preflight and backup.

## Stage B — Production migration 011 (completed; do not rerun)

The owner reports successful deployment to the intended project. The command block is retained as the recorded deployment procedure only; do not run it again. The read-only history check confirms exactly migrations 001–011 are applied. Never modify deployed migrations 001–011.

```powershell
Set-Location C:\Projects\LifeOS
if ((Get-Content -LiteralPath '.\supabase\.temp\project-ref' -Raw).Trim() -cne 'ifyauujemdbwyybemkhw') {
  throw 'The linked project does not match LifeOS production.'
}
if ((Get-FileHash -LiteralPath '.\supabase\migrations\202611270011_vault_core.sql' -Algorithm SHA256).Hash -cne '029A14BE1EC19003EA9AEDDE56D90128B7DBC1423F1744EDA53C06E33FCCCCC2') {
  throw 'Migration 011 differs from the reviewed candidate.'
}
Remove-Item Env:SUPABASE_YES -ErrorAction SilentlyContinue
npx --yes supabase@3.4.0 db push --remote --skip-vault
if ($LASTEXITCODE -ne 0) { throw 'Vault migration command failed. Check the live state before retrying.' }
```

## Stage C — Post-deployment verification and synthetic hosted Storage tests

The owner reports the read-only postcheck passed using the Stage A checkpoint. It compared saved data/RPC fingerprints and archive checksum and verified exact migration history through 011. Do not repeat it without new evidence or a specific discrepancy. The remaining Stage C gate is the synthetic hosted Storage functional test and cleanup below.

```powershell
Set-Location C:\Projects\LifeOS
$vaultCheckpoint = 'C:\Users\saake\AppData\Local\LifeOS\backups\20261202-091013-77e83aca\vault-011-checkpoint.json'
if (-not (Test-Path -LiteralPath $vaultCheckpoint -PathType Leaf)) { throw 'Vault checkpoint is missing.' }
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\supabase\scripts\backup_hosted_before_004_009.ps1 -VerifyVault011Snapshot "$vaultCheckpoint"
if ($LASTEXITCODE -ne 0) { throw 'Vault migration postcheck failed.' }
```

The owner-confirmed result is `Vault migration 011 POST-CHECK: PASS`. Reported checks include database constraints/indexes, migration history, Finance RPC identity and protected-data preservation, RLS ownership, RPC-only writes and authenticated-only grants, SECURITY DEFINER hardening, encrypted metadata, private Storage, quota/headroom, Storage commit guard and Vault state consistency. Project Storage is 0 bytes, 0 objects, and 0 unverifiable objects. Finance/profile writes may resume because the owner postcheck passed; pause them only if a future checkpoint explicitly requires it.

### Synthetic hosted Storage test and cleanup

For an unlinked checkout, run the [same aggregate inventory query](../../supabase/scripts/vault_storage_inventory.sql) in the intended LifeOS project SQL Editor before testing and after cleanup. Stop unless all three counts are zero and empty_baseline is PASS.

Use a dedicated synthetic test account that has no real Vault data. Use only a short synthetic note and a small generated PDF or image. Do not use real personal documents or copy recovery keys, tokens, or decrypted content into logs. Record the production postcheck baseline (`0` bytes, `0` objects, `0` unverifiable sizes) before testing.

1. In the current audited web client, create a Vault for the synthetic test account, add one synthetic note and upload one small synthetic file. Confirm the UI shows the entry and usage, then open/download the file and verify its bytes locally.
2. With the same test account, attempt the ordinary upload flow without completing the app's reservation flow only in an isolated synthetic environment; expect Storage to reject it and leave no object. Do not improvise a request using copied bearer tokens.
3. Start another small synthetic upload, interrupt connectivity, restore it, and use the app's retry/reconciliation flow. Confirm there is one logical entry, the file opens, and no orphan object remains. If a reservation stays pending, stop and preserve the sanitized operation status for diagnosis; do not delete Storage rows manually.
4. Delete all synthetic entries through the Vault UI. Confirm the Vault shows zero active entries and zero used bytes, and wait for any supported cleanup/reconciliation flow to finish.
5. Run the read-only whole-project inventory query below. It must return the Stage A baseline (`object_bytes=0`, `object_count=0`, `unverifiable_objects=0`). If it does not, stop Vault use, inspect the test operation through the app and rerun the query after supported cleanup. Keep the synthetic account's empty envelope/audit trail intact unless separate cleanup is approved.

```powershell
Set-Location C:\Projects\LifeOS\apps\client
$vaultStorageSql = @'
WITH inventory AS (
  SELECT
    COALESCE(sum(CASE WHEN COALESCE(metadata->>'size','') ~ '^[0-9]{1,12}$' THEN (metadata->>'size')::bigint ELSE 0 END),0)::bigint AS object_bytes,
    count(*)::bigint AS object_count,
    count(*) FILTER (WHERE COALESCE(metadata->>'size','') !~ '^[0-9]{1,12}$')::bigint AS unverifiable_objects
  FROM storage.objects
)
SELECT *,
  CASE WHEN object_bytes=0 AND object_count=0 AND unverifiable_objects=0 THEN 'PASS' ELSE 'FAIL' END AS empty_baseline
FROM inventory;
'@
$vaultStorageQuery = Join-Path $env:TEMP ('lifeos-storage-inventory-' + [guid]::NewGuid().ToString('N') + '.sql')
Set-Content -LiteralPath $vaultStorageQuery -Value $vaultStorageSql -Encoding ASCII
try {
  Set-Location C:\Projects\LifeOS
  $vaultExpectedProject = 'ifyauujemdbwyybemkhw'
  $vaultLinkedProject = (Get-Content -LiteralPath '.\supabase\.temp\project-ref' -Raw).Trim()
  if ($vaultLinkedProject -cne $vaultExpectedProject) { throw 'The linked project is not the intended LifeOS production project.' }
  npx --yes supabase@3.4.0 db query --remote --read-only --file $vaultStorageQuery --output-format json
  if ($LASTEXITCODE -ne 0) { throw 'Read-only Storage inventory query failed.' }
} finally {
  Remove-Item -LiteralPath $vaultStorageQuery -Force -ErrorAction SilentlyContinue
}
```

Run this query once before synthetic writes and again after deleting all synthetic entries. Require `empty_baseline = PASS` and all three inventory values equal zero. The query is read-only and checks the whole project Storage inventory.

If a command fails or the postcheck reports a failure, stop the Vault rollout, retain the backup and checkpoint, and review the actual target, history and failing checks. Preserve hosted data and history while deciding whether a diagnosed correction needs a reviewed forward migration. Keep a database restore for an isolated recovery drill or a separately authorized incident recovery.

### Browser runtime setup and evidence

Prefer an existing isolated Supabase test environment with 011 and a test user. Run both clients against the same test owner UUID to validate interoperability. A raw local PostgreSQL test cluster cannot provide Supabase Auth, PostgREST and Storage API behavior. If authorized to do a hosted smoke after the postcheck, use the intended project with approved synthetic records only. Verify Storage usage remains comfortably within the current Free allowances. Use small synthetic files for repeated interactions.

The paired test above covers the normal hosted transfer and cleanup paths. Hosted interruption, recovery, credential rotation, biometric cancellation and enrollment invalidation remain separate checks. Never alter personal device enrollment to test invalidation.

### Browser setup

Follow the [owner runtime guide](VAULT_RUNTIME_TEST_GUIDE.md#3-test-the-browser-and-cross-platform-encryption) for the browser export and local server command. It uses the configured `preview` environment, verifies the production project reference without displaying values, and removes its temporary environment file on exit. Open `http://localhost:8091/vault`; require `window.isSecureContext && !!globalThis.crypto?.subtle` to be true. For an HTTPS browser release, also test direct route refresh and crypto on the hosted URL. Encrypted backup export requires a secure context and a browser with File System Access API write permission, such as desktop Chrome or Edge. [Expo web export and serve reference](https://docs.expo.dev/guides/publishing-websites/)

## Stage D — Android preview APK and runtime testing

Build preparation is verified for the first post-audit internal Android APK. App identity is `com.lifeos.personal`; the EAS project is the existing `lifeos` project. The configured `preview` profile uses internal distribution, selects EAS `preview` environment and produces an APK. The preview environment contains both required public Supabase variables and its URL matches production project `ifyauujemdbwyybemkhw`; values were not printed. The separate EAS `production` environment lacks these variables but is not selected by this profile. No service-role variable was present. Existing Android JKS signing credentials are configured; no credential changes were made.

The owner reports installing EAS preview build 8, ID `9b40bf9e-bd81-44e4-9315-4a0245051000` (profile `preview`, internal APK, app version `0.1.0`/version code `1`). A read-only EAS build-list check earlier showed it `in progress`; the owner’s physical test has since exposed DV-BUG-001. The last quota check before submission was 0/15 Android and 0/30 total builds with $0 estimated overage. This is an internal validation APK, not Store submission or production release. Hosted functional tests and physical runtime tests remain required; Android P0 remains open. The current diagnostic changes are not in build 8; do not submit a new APK without explicit owner approval.

A read-only `eas build:inspect --platform android --stage archive --profile preview` confirmed that the inspected EAS build input contained all 13 of 13 files under `src/features/vault`, the Vault route, and the audited key-check and biometric-binding modules. The inspected archive did not include dotenv or signing credential files. The owner reports build 8 contains the audited implementation. The new DV-BUG-001 progress and timing changes were made after build 8 and require a later owner-approved APK to collect stage logs on device.

```powershell
Set-Location C:\Projects\LifeOS\apps\client
eas build --platform android --profile preview --non-interactive --freeze-credentials
if ($LASTEXITCODE -ne 0) { throw 'Android preview APK build failed.' }
```

The command above records the submission form for the next owner-approved diagnostic APK. Build 8 has already been installed; do not run this command without explicit owner approval.

### Android setup

Use a physical device with the current source and an appropriate test endpoint. A compatible Expo Go installation can give preliminary native results when the relevant APIs are available. Complete release validation in the separately approved signed client that includes the changes. Expo Go results cannot establish app-specific SecureStore, signing, upgrade or standalone startup behavior. [Expo native test setup](https://docs.expo.dev/get-started/set-up-your-environment/)

For the optional Expo Go smoke, use a fresh Windows PowerShell console on a trusted local network. Scan the QR from the same network, then sign in to the test environment. Use an HTTPS test endpoint reachable by the device, or USB forwarding if an existing local Supabase stack listens on port 54321 and the device can reach it at `http://localhost:54321`.

```powershell
Set-Location C:\Projects\LifeOS\apps\client
$env:EXPO_NO_DOTENV = '1'
$env:EXPO_PUBLIC_SUPABASE_URL = Read-Host 'Test Supabase URL reachable by the device'
$env:EXPO_PUBLIC_SUPABASE_ANON_KEY = Read-Host 'Test Supabase public key'
try {
  npx --no-install expo start --go --host lan --port 8084
} finally {
  Remove-Item Env:EXPO_NO_DOTENV,Env:EXPO_PUBLIC_SUPABASE_URL,Env:EXPO_PUBLIC_SUPABASE_ANON_KEY -ErrorAction SilentlyContinue
}
```

For an already approved and available signed APK, perform the installation from Windows PowerShell. Preserve the installed app and its data if the update is rejected. Use the [Android regression checklist](../../ANDROID_REGRESSION_CHECKLIST.md) for installation and general app evidence.

```powershell
Set-Location C:\Projects\LifeOS
$adb = '.\platform-tools\adb.exe'
& $adb devices -l
$vaultApk = Read-Host 'Path to the reviewed signed APK'
& $adb install -r "$vaultApk"
if ($LASTEXITCODE -ne 0) { throw 'Android update failed. Preserve the current installation.' }
& $adb shell dumpsys package com.lifeos.personal | Select-String 'versionName=|versionCode='
```

The quota/environment check was completed before build 8. Do not submit another build while it is active; recheck current quota and active-build status before any later build. Keep Android P0 open until the signed APK passes the physical-device checklist.

### Runtime checklist

Record platform and version, build ID or export timestamp, test target type, UTC or local test time, and Pass, Fail or Blocked per case. Keep recovery keys, secrets, identities, document content and identifying logs private. Run the shared checks on both platforms using a non-sensitive note, PDF, JPEG and PNG. Identify Android-only and web-only checks in the results.

Use the step-by-step [owner runtime guide](VAULT_RUNTIME_TEST_GUIDE.md). This table is the single expected-results checklist for Android and browser testing.

| Area | Check and expected result |
|---|---|
| Startup and Finance preservation | Install/update the reviewed signed APK, confirm `com.lifeos.personal` starts and remains stable through cold start, restart, sign-in and sign-out. Exercise existing Finance accounts, transactions, categories, budgets, recurrence, reports and exports with the test owner; verify baseline records and RPC-backed operations remain intact. |
| Setup and recovery | Create a Vault for the test owner. Save the displayed recovery key separately from the fixture backup. Lock, reject an incorrect passphrase, then unlock with the correct passphrase and recovery key. Start rotation, confirm the replacement recovery key is shown before the envelope change, and save it before using Continue to Vault. Check that leaving without confirming preserves the existing credentials. After confirmed rotation, verify the current Vault opens with both replacement credentials. Store any original backup and the credentials for that archive separately. |
| Cross-platform AES-GCM | Upload a synthetic PDF or image and save a note on Android. From the browser, unlock the same test Vault, open both and compare the original and exported file SHA-256. Repeat with items created in the browser and opened on Android, including after a credential rotation. Exercise a non-ASCII title and note body. |
| Lock and owner transitions | Open a note or edit a draft and use manual lock, five minutes idle, background/foreground, browser tab visibility, page refresh, app restart, sign-out and, where available, switching between test accounts. Verify the unlock boundary and absence of prior decrypted content and drafts. |
| Android biometric unlock | On the signed client, enable biometrics following passphrase unlock, relock and verify the real device prompt. Cancel the prompt, then authenticate. Remove the biometric key, relock and verify that biometric access is unavailable and passphrase unlock still works. Change biometric enrollment on a disposable test device if available and confirm the app recovers through a passphrase. |
| Documents, notes and organization | Add supported synthetic fixtures. Exercise secure note creation and revision editing, metadata and expiry edits, folder creation/moves, tags, unlocked search, favourites and the activity/history view. Verify saved state after lock/unlock. On Android, test system file and directory pickers for upload, export, backup and restore. When a picker backgrounds LifeOS, the Vault re-locks. The selected file or directory remains pending until you explicitly continue with the needed credential after returning. Cancel a picker or pending selection and verify no operation ran. Try an unsupported benign file and verify a clear rejection. |
| Preview and export | Preview a synthetic file, return or lock and check that LifeOS's plaintext preview handle is cleaned up. On an inspectable Android debug build, verify the app's `lifeos-vault-preview` cache directory is cleaned up after return, lock and forced restart followed by a fresh Vault visit. Record a signed release cache check as unobservable if Android prevents sandbox inspection. On web, verify the temporary preview tab and Blob lifetime, popup-blocked handling and explicit download. Cancel destination selection where supported, then export to a dedicated private test location, verify the file bytes and remove your test copy. A system viewer or user-selected export can retain its own copy. |
| Quota and isolation | Use two disposable test owners where available. Verify that the second owner sees only its Vault. Lower the first owner's personal quota within the disposable fixture and verify a file beyond its remaining capacity is rejected cleanly while existing files remain readable and usage stays consistent. |
| Interrupted upload and deletion | On isolated synthetic data, interrupt and restore connectivity during a write. Refresh or retry through the app and verify one active item, correct quota and no unresolved cleanup. Repeat when deleting a disposable item, then verify that it no longer appears and the expected quota is restored. Confirm file and note uploads still work after this recovery. |
| Hosted Storage quota and cleanup | With the dedicated synthetic owner only, set up/unlock the Vault, upload a small generated encrypted file, retrieve and authenticate/decrypt it, and create/edit a synthetic note. Verify displayed byte accounting and hosted quota accounting. Exercise an interrupted upload through app retry/recovery. Delete every synthetic file and note using the Vault UI, wait for supported cleanup, and run the read-only project inventory check. Require baseline `0` bytes, `0` objects and `0` unverifiable objects before ending; do not manually delete Storage rows or use copied bearer tokens. |
| Encrypted backup and restore | Export a backup folder. Retain the complete folder, including `lifeos-vault-backup.json`, the required `lifeos-vault-backup.proof` authentication file, and ciphertext artifacts with opaque IDs. Open the manifest locally to verify synthetic titles and note text are absent. Restore with the same test owner and the backup's credential. Verify an incomplete copy with the proof omitted is rejected before importing. Repeat a complete restore to confirm existing items stay single. Delete one synthetic item through LifeOS, restore it from backup and compare the recovered bytes. Cancel folder selection and verify no imports. |
| Expiry privacy | Add one synthetic expiry within 30 days and one outside that window. The near date is visible in the unlocked Vault expiry panel. Check Home and device or browser notifications while locked for absence of synthetic dates and titles. |
| Android stability and accessibility | Repeat startup, opening files, recovery and lock cycles. Check soft keyboard, Back gesture, safe areas and large text in the note, folder and metadata forms. Record crashes or unusable flows with a sanitized app trace. |

Review any failed required check before enabling sensitive use. Keep Android P0 open until the signed build passes physical validation. Report hosted preflight, migration, postflight, synthetic runtime, and release enablement as separate outcomes.
