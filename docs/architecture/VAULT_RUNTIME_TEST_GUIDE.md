# Digital Vault runtime test guide

This guide is for the audited Android preview APK and the browser client. Use the single expected-results checklist in [VAULT_RELEASE.md](VAULT_RELEASE.md#runtime-checklist) to record Pass, Fail or Blocked for each test. The owner has installed build 8 and reported DV-BUG-001: setup remained on “Setting up…” for over three minutes. The diagnostic changes described in [VAULT_BUGS.md](VAULT_BUGS.md) are not in build 8; collecting their stage timings requires a later APK after explicit owner approval. Check the [build 8 page](https://expo.dev/accounts/mandava_saak/projects/lifeos/builds/9b40bf9e-bd81-44e4-9315-4a0245051000) for its final artifact details.

The configured preview environment connects to production. This guide does not itself authorize a test run; hosted uploads create production test objects. Run them only with the dedicated synthetic account as the approved Stage C test, and complete the cleanup verification before ending.

## Before testing

1. Use a dedicated synthetic Supabase account with no real Vault or Finance data. The preview profile connects to the production project. Do not use a personal account for Vault uploads, and do not edit real Finance records. If no synthetic account exists, create one only through the app's normal approved sign-up path; never use a service-role key or direct database insert to create the test identity.
2. Keep a private test note containing the synthetic passphrase and recovery key outside the Vault backup. Never put credentials or plaintext in this repository, a note, screenshot, console output or test report.
3. Use the generated fixtures in [`docs/test-fixtures`](../test-fixtures/README.md): a 203-byte UTF-8 note reference, a 769-byte one-page PDF, and small PNG/JPEG color grids. They contain no personal data.
4. Have an Android phone on Wi-Fi, its screen lock configured, and biometrics enabled only on a disposable/test device. Do not remove fingerprints or face enrollment from a personal device for this test.
5. Before any hosted Vault operation, run the read-only Storage inventory command in [VAULT_RELEASE.md](VAULT_RELEASE.md#synthetic-hosted-storage-test-and-cleanup) and confirm `empty_baseline = PASS`, `0` bytes, `0` objects and `0` unverifiable objects. Stop if the baseline differs.

## 1. Install the completed preview APK

For the diagnostic rerun, wait until the owner-approved APK containing the new setup timing is finished. Build 8 is already installed and does not contain those diagnostics. Download the approved APK and run the following in Windows PowerShell 5.1. `adb install -r` updates the app without clearing its existing data. Do not uninstall the app or run `pm clear`.

The repository already contains Android Platform Tools at `C:\Projects\LifeOS\platform-tools`; ADB 1.0.41 was verified with the OnePlus authorized. Its directory has been added to the Windows user PATH. If `adb` is not recognized in an already-open PowerShell window, open a new one or use the bundled executable path below.

```powershell
Set-Location C:\Projects\LifeOS
$adb = '.\platform-tools\adb.exe'
$vaultApk = Read-Host 'Path to the downloaded preview APK'
Get-FileHash -LiteralPath $vaultApk -Algorithm SHA256
& $adb devices -l
& $adb install -r "$vaultApk"
if ($LASTEXITCODE -ne 0) { throw 'Install failed. Preserve the current app and its data.' }
& $adb shell dumpsys package com.lifeos.personal | Select-String 'versionName=|versionCode='
```

Record the EAS build ID, APK SHA-256, device model and Android version. Confirm the app starts, signs in, and reaches the Finance area. Check Finance read-only for normal loading and preservation; do not create, edit or delete real financial records.

## 2. Exercise Vault on Android

1. Sign in with the dedicated synthetic account. Create a Vault with a new test-only passphrase. Save the recovery key separately and privately. Lock, verify a wrong passphrase is rejected, then unlock with the correct passphrase.
2. Copy the synthetic note text into a Secure Note. Upload the PDF and image fixtures. Verify the app shows the expected entries and byte usage. Open or download each item and confirm the PDF text and color-grid image render correctly.
3. Edit the note to create a revision. Exercise a folder, tag, favourite, search and activity/history view. Confirm saved state after lock and unlock.
4. Test manual lock and the configured idle lock by leaving the Vault untouched for five minutes. Also background/foreground the app, sign out, and restart it. Confirm decrypted content is hidden until a fresh unlock.
5. On a test device only, enable biometric unlock, cancel the prompt once, then authenticate. Remove the Vault biometric credential and verify passphrase unlock still works. If testing enrollment invalidation, use a disposable device and verify the app falls back to the passphrase.
6. Preview the PDF and image. Return to the Vault and lock it; verify the app preview is cleared. Explicitly export one item to a private temporary test folder and compare its SHA-256 with the fixture README. Remove the plaintext export and empty that folder after testing. Do not send the file to another device or open it in a cloud-synced viewer.
7. Export the encrypted Vault backup. Keep its manifest, proof and ciphertext files together, separately from the test recovery key. Restore it using the test account and verify the entries remain readable. Do not use an older development backup without its required authentication proof.

If setup stalls again, note the last visible stage and elapsed time. With USB debugging enabled and the device authorized, retrieve only the app's safe stage timing records in a PowerShell window; do not clear the log buffer or share unfiltered logs.

```powershell
Set-Location C:\Projects\LifeOS
$evidence = Join-Path $env:LOCALAPPDATA 'LifeOS\runtime\build9-vault'
.\scripts\android\Collect-VaultSetupTiming.ps1 -EvidenceDirectory $evidence
```

The collector reads only the existing ReactNativeJS log buffer, does not clear it, and outputs allowlisted stage names, phases and elapsed milliseconds. It never prints raw log lines. The timing records do not contain passphrases, recovery keys, encryption keys, owner IDs or ciphertext. See [Android runtime helpers](../../scripts/android/README.md).

## DV-BUG-001 diagnostic release procedure

Do not run the build command until the owner explicitly approves one diagnostic APK. The local Android SDK, Java and Gradle toolchain are absent; use the existing internal `preview` EAS profile so the configured Android signing credentials and application identity are retained.

### Build command (approval required)

```powershell
Set-Location C:\Projects\LifeOS\apps\client
eas build --platform android --profile preview --non-interactive
```

Download the resulting internal APK from the completed EAS build. Before installing, verify the OnePlus is authorized and install as an in-place update. A signature mismatch must stop the procedure; never uninstall or clear data to work around it.

```powershell
$adb = 'C:\Projects\LifeOS\platform-tools\adb.exe'
$vaultApk = Read-Host 'Path to the owner-approved diagnostic APK'
Get-FileHash -LiteralPath $vaultApk -Algorithm SHA256
& $adb devices -l
if ($LASTEXITCODE -ne 0) { throw 'ADB device check failed.' }
& $adb install -r $vaultApk
if ($LASTEXITCODE -ne 0) { throw 'In-place update failed. Do not uninstall or clear app data.' }
& $adb shell dumpsys package com.lifeos.personal | Select-String 'versionName=|versionCode='
```

Keep ADB connected. Have the owner enter the test passphrase directly on the phone and start setup **once**. Do not send the passphrase in chat. After the run, save and display only the safe diagnostic records; do not clear the device log buffer or dump unrelated logs.

Use `Collect-VaultSetupTiming.ps1` above after the single reproduction. If it reports no events, preserve the device and app state and report only that no allowlisted timing events were found; do not collect unfiltered logcat.

The sink now uses `console.log`; Expo documents that production-mode console logs still reach Android native logs and are available through `adb logcat` ([Expo logging documentation](https://docs.expo.dev/workflow/logging/)). The Android Hermes export was checked for the timing marker and AES stage identifiers. The signed APK/device path still needs this runtime confirmation.

## 3. Test the browser and cross-platform encryption

The easiest interoperability test is to use the same synthetic account and the same Vault on both clients. Do not transfer a master key or recovery key between platforms. Unlock each client with the test passphrase. Create the note/PDF on Android and open them in the browser; then create a second note or upload the PNG in the browser and open it on Android. For the file in each direction, explicitly export to the private test folder and compare SHA-256 with the original fixture. A matching hash confirms the decrypted bytes match.

For a local browser run, export and serve the current web client from the client checkout. The command pulls the selected EAS preview environment into a temporary file, extracts only the two public Supabase settings without printing their values, verifies the project reference, and deletes the temporary environment file on exit. Use a fresh PowerShell window and stop the local server with Ctrl+C when finished.

```powershell
Set-Location C:\Projects\LifeOS\apps\client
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
