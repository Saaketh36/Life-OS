# Digital Vault runtime test guide

This guide is for the audited Android preview APK and the browser client. Use the single expected-results checklist in [VAULT_RELEASE.md](VAULT_RELEASE.md#runtime-checklist) to record Pass, Fail or Blocked for each test. For current evidence see the [Android report](ANDROID_RUNTIME_TEST_REPORT.md). The existing test Vault has already been initialized. Never repeat setup on that account.

The configured preview environment connects to production. This guide does not itself authorize a test run; hosted uploads create production test objects. Run them only with the dedicated synthetic account as the approved Stage C test, and complete the cleanup verification before ending.

## Before testing

1. Use a dedicated synthetic Supabase account with no real Vault or Finance data. The preview profile connects to the production project. Do not use a personal account for Vault uploads, and do not edit real Finance records. If no synthetic account exists, create one only through the app's normal approved sign-up path; never use a service-role key or direct database insert to create the test identity.
2. Keep a private test note containing the synthetic passphrase and recovery key outside the Vault backup. Never put credentials or plaintext in this repository, a note, screenshot, console output or test report.
3. Use the generated fixtures in [`docs/test-fixtures`](../test-fixtures/README.md): a 203-byte UTF-8 note reference, a 769-byte one-page PDF, and small PNG/JPEG color grids. They contain no personal data.
4. Have an Android phone on Wi-Fi, its screen lock configured, and biometrics enabled only on a disposable/test device. Do not remove fingerprints or face enrollment from a personal device for this test.
5. Before any hosted Vault operation, run the read-only Storage inventory command in [VAULT_RELEASE.md](VAULT_RELEASE.md#synthetic-hosted-storage-test-and-cleanup) and confirm `empty_baseline = PASS`, `0` bytes, `0` objects and `0` unverifiable objects. Stop if the baseline differs.

## 1. Install the completed preview APK

Follow the [Android installation checklist](../../ANDROID_REGRESSION_CHECKLIST.md#installation-and-evidence). A build approval covers only that submission. Preserve the current installation and its data. Verify sign-in and Finance loading read-only.

## 2. Exercise Vault on Android

1. Sign in privately to the approved synthetic account. Unlock its existing Vault privately. If setup appears unexpectedly, stop and verify the account and connection. Keep screen inspection off during sign-in, unlock and recovery.
2. Create the synthetic note and one-page PDF entry on Android. Reserve the PNG for the browser in section 3. Select the PDF by its known name, verify the displayed name and size, then continue once. If a transfer fails, check pending state and usage before retrying. Do not create another entry to bypass an error. Check the same entries in the browser as described below.

The remaining cases describe broader release coverage. Obtain separate approval where they require additional hosted changes or device settings.

3. Edit the note to create a revision. Exercise a folder, tag, favourite, search and activity/history view. Confirm saved state after lock and unlock.
4. Test manual lock and the configured idle lock by leaving the Vault untouched for five minutes. Also background/foreground the app, sign out, and restart it. Confirm decrypted content is hidden until a fresh unlock.
5. On a test device only, enable biometric unlock, cancel the prompt once, then authenticate. Remove the Vault biometric credential and verify passphrase unlock still works. If testing enrollment invalidation, use a disposable device and verify the app falls back to the passphrase.
6. Preview the PDF and image. Return to the Vault and lock it; verify the app preview is cleared. Explicitly export one item to a private temporary test folder and compare its SHA-256 with the fixture README. Remove the plaintext export and empty that folder after testing. Do not send the file to another device or open it in a cloud-synced viewer.
7. Export the encrypted Vault backup. Keep its manifest, proof and ciphertext files together, separately from the test recovery key. Restore it using the test account and verify the entries remain readable. Do not use an older development backup without its required authentication proof.

For historical setup investigation see [Vault bugs](VAULT_BUGS.md) and the [sanitized diagnostic helpers](../../scripts/android/README.md). Do not rerun setup to collect timing.

## 3. Test the browser and cross-platform encryption

The easiest interoperability test is to use the same synthetic account and the same Vault on both clients. Do not transfer a master key or recovery key between platforms. Unlock each client with the test passphrase. Create the note/PDF on Android and open them in the browser; then upload the PNG once in the browser and open it on Android. For the file in each direction, explicitly export to the private test folder and compare SHA-256 with the original fixture. A matching hash confirms the decrypted bytes match.

For a local browser run, export and serve the current web client from the client checkout. The command pulls the selected EAS preview environment into a temporary file, extracts only the two public Supabase settings without printing their values, verifies the project reference, and deletes the temporary environment file on exit. Use a fresh PowerShell window and stop the local server with Ctrl+C when finished.

```powershell
Set-Location C:\Projects\Life-OS\apps\client
$vaultEnvFile = Join-Path $env:TEMP ('lifeos-vault-env-' + [guid]::NewGuid().ToString('N') + '.env')
$vaultWebExport = Join-Path $env:TEMP ('lifeos-vault-web-' + [guid]::NewGuid().ToString('N'))
$env:EXPO_NO_DOTENV = '1'
try {
  eas env:pull preview --path "$vaultEnvFile" --non-interactive
  if ($LASTEXITCODE -ne 0) { throw 'Could not obtain the configured preview environment.' }

  $vaultWebVars = @{}
  foreach ($line in Get-Content -LiteralPath $vaultEnvFile) {
    if ($line -match '^\s*(EXPO_PUBLIC_SUPABASE_URL|EXPO_PUBLIC_SUPABASE_ANON_KEY)\s*=\s*(.*)\s*$') {
      $name = $matches[1]
      $value = $matches[2].Trim()
      if ($value.Length -ge 2 -and $value.StartsWith('"') -and $value.EndsWith('"')) {
        $value = $value.Substring(1, $value.Length - 2)
      }
      $vaultWebVars[$name] = $value
    }
  }
  if (-not $vaultWebVars['EXPO_PUBLIC_SUPABASE_URL'] -or -not $vaultWebVars['EXPO_PUBLIC_SUPABASE_ANON_KEY']) {
    throw 'The preview environment is missing a required public Supabase variable.'
  }
  if ($vaultWebVars['EXPO_PUBLIC_SUPABASE_URL'] -notmatch 'ifyauujemdbwyybemkhw') {
    throw 'The preview URL does not match the intended LifeOS production project.'
  }
  $env:EXPO_PUBLIC_SUPABASE_URL = $vaultWebVars['EXPO_PUBLIC_SUPABASE_URL']
  $env:EXPO_PUBLIC_SUPABASE_ANON_KEY = $vaultWebVars['EXPO_PUBLIC_SUPABASE_ANON_KEY']
  Remove-Item -LiteralPath $vaultEnvFile -Force -ErrorAction SilentlyContinue

  npx --no-install expo export --platform web --output-dir "$vaultWebExport"
  if ($LASTEXITCODE -ne 0) { throw 'Vault web export failed.' }
  npx --no-install expo serve "$vaultWebExport" --port 8091
} finally {
  Remove-Item Env:EXPO_NO_DOTENV,Env:EXPO_PUBLIC_SUPABASE_URL,Env:EXPO_PUBLIC_SUPABASE_ANON_KEY -ErrorAction SilentlyContinue
  Remove-Item -LiteralPath $vaultEnvFile -Force -ErrorAction SilentlyContinue
}
```

Open `http://localhost:8091/vault`. Confirm `window.isSecureContext && !!globalThis.crypto?.subtle` is true in the browser console. Sign in as the same synthetic owner, unlock the same Vault, and run the browser side of the shared checklist. Test a page refresh and relaunch after lock. Do not paste environment values into the browser console or test notes.

## 4. Finish and verify cleanup

Delete every synthetic file and note through the Vault UI. Wait for the supported cleanup/reconciliation flow, then run the read-only Storage inventory command again. It must return `empty_baseline = PASS`, `object_bytes = 0`, `object_count = 0`, and `unverifiable_objects = 0`. If any count is nonzero, stop Vault uploads and do not manually delete database rows or Storage objects; record the sanitized operation state and investigate through the supported app flow. Remove local plaintext exports and fixture copies from the test export folder. Keep the empty test Vault envelope/audit history unless separate account cleanup is explicitly approved.

Use the single [runtime checklist with expected results](VAULT_RELEASE.md#runtime-checklist) for all Android and browser cases. Record Pass/Fail/Blocked, test build ID, device/browser versions and date; omit credentials, identities, screenshots with personal data and document contents.
