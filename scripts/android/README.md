# LifeOS Android Runtime Helpers

Windows PowerShell 5.1-compatible, package-scoped diagnostics for the authorized LifeOS Android device. See the [runtime report](../../docs/architecture/ANDROID_RUNTIME_TEST_REPORT.md) for tested builds. These scripts never uninstall LifeOS or clear its data.

## Safety rules

- Default ADB path is `C:\Projects\LifeOS\platform-tools\adb.exe`; pass `-AdbPath` if it changes.
- Connect and authorize exactly one device or pass `-Serial`. Scripts do not print serials.
- Install is refused unless Android SDK `aapt` can verify the APK package is `com.lifeos.personal` and that package is already installed. Installation uses `adb install -r`; Android enforces signing compatibility. The installer pins the selected device and verifies that its single installed base APK has the same SHA-256 as the local file before reporting success.
- Use a verified Android SDK aapt executable. See the [current paths and installation checks](../../ANDROID_REGRESSION_CHECKLIST.md#installation-and-evidence). The older default ADB path above is absent on this workstation. Pass the verified executable with `-AdbPath`.
- Startup uses `am force-stop` only and starts `com.lifeos.personal/.MainActivity` explicitly. It never clears app data, uninstalls, or changes app permissions.
- Screenshots require `-AllowSensitiveContent`, check LifeOS foreground before/after capture, refuse overwrite and network output paths, and delete the temporary device copy. Keep screenshots local and private.
- UI hierarchy is parsed in a temp file. Only node count and exact static navigation labels (`Home`, `Dashboard`, `Finance`, `Vault`, `Settings`) are reported; raw hierarchy is deleted and never printed.
- One-shot Vault collection reads the existing buffer without clearing it. `Watch-VaultSetupTiming.ps1` streams while setup runs. Both emit only allowlisted stage, phase and elapsed-time fields; neither prints or saves raw log lines. Never collect or share unfiltered logcat.
- Runtime report files contain only sanitized allowlisted metadata and measurements. Do not add names, financial values, account identifiers, credentials or free-form notes.

## Commands

Run from the repository root in Windows PowerShell 5.1. Quote file paths containing spaces. Evidence directory must be a new private local directory (not a network share).

Create one evidence directory for the complete run. Each script writes a separate allowlisted JSON file there and refuses to overwrite its own prior result.

```powershell
$evidence = Join-Path $env:LOCALAPPDATA 'LifeOS\runtime\build9'
.\scripts\android\Install-LifeOSApk.ps1 -ApkPath 'C:\Users\Example\Downloads\lifeos-preview.apk' -EvidenceDirectory $evidence
```

```powershell
.\scripts\android\Measure-LifeOSStartup.ps1 -Runs 3 -EvidenceDirectory $evidence
```

```powershell
.\scripts\android\Get-LifeOSCrashAnr.ps1 -EvidenceDirectory $evidence
.\scripts\android\Inspect-LifeOSHierarchy.ps1 -EvidenceDirectory $evidence
```

```powershell
.\scripts\android\Test-LifeOSNavigation.ps1 -EvidenceDirectory $evidence
```

```powershell
.\scripts\android\Collect-VaultSetupTiming.ps1 -EvidenceDirectory $evidence
```

For an active setup attempt, start the streaming sanitizer first. It reads only the ReactNativeJS log tag, prints and saves allowlisted Vault stage names, phases and elapsed milliseconds, and never prints or retains raw log lines:

```powershell
.\scripts\android\Watch-VaultSetupTiming.ps1 -EvidenceDirectory $evidence -WatchSeconds 300
```

```powershell
.\scripts\android\Capture-LifeOSScreenshot.ps1 -OutputPath "$env:LOCALAPPDATA\LifeOS\runtime\lifeos-dashboard.png" -AllowSensitiveContent
```

```powershell
.\scripts\android\New-LifeOSRuntimeReport.ps1 -EvidenceDirectory "$env:LOCALAPPDATA\LifeOS\runtime\build9" -OutputPath "$env:LOCALAPPDATA\LifeOS\runtime\build9-report.md" -DeviceModel 'OnePlus 13R' -AndroidVersion '17'
```

Run the UI scripts only while LifeOS is on screen. `Test-LifeOSNavigation.ps1` taps only a visible allowlisted Dashboard/Finance/Vault navigation node; it has no coordinate fallback and fails closed if the selected-tab state is not exposed. Do not run while the owner is entering a passphrase or viewing real records.

## Full runtime sequence

1. Verify the EAS build state and APK hash from the owner-approved build output. Do not submit a new build from these scripts.
2. Install in place and confirm package/version. If package identity or signing does not match, stop; do not uninstall or clear data.
3. Measure cold/warm startup and collect package-scoped crash/ANR metadata.
4. Have the owner open LifeOS and navigate to Dashboard, Finance and Vault. Keep Finance read-only. Use only the approved synthetic Vault test account/data.
5. If Vault setup is reproduced, have the owner enter the synthetic passphrase directly. Collect only the safe timing report after the attempt. Never enter credentials into script arguments or terminal history.
6. Capture a screenshot only when needed, explicitly consenting to visible dashboard data. Inspect the UI hierarchy through the sanitized summary only.
7. Generate the sanitized report. Review screenshots locally and exclude them from the report unless the owner explicitly requests them.

The exact installed EAS build identity cannot be inferred from Android package metadata alone. Record the EAS build ID and APK SHA-256 separately from owner-visible EAS/APK details; do not fabricate either from version code.

## Local Android configuration check

From C:\Projects\Life-OS\apps\client run the following after installing locked dependencies.

```powershell
node scripts/check-android-prebuild.mjs
```

The check creates a disposable project, links installed dependencies, runs Expo prebuild offline without installing packages and verifies the generated package, backup policy and SQLCipher property. On Windows it converts absolute glob separators to forward slashes inside the child process to avoid a stall during SDK 58 package renaming. It leaves app sources and installed dependencies untouched.

### Updated preview acceptance

1. Confirm the existing package, signer and version before an authorized in-place update. Never clear app data. Use synthetic records throughout.
2. Repeat the Vault setup and recovery checks, then export and restore a synthetic note and PDF. Verify a damaged copy is rejected with existing items unchanged.
3. Load Finance online. Disable connectivity and save one expense on device. Compare the unconfirmed total and confirmed balance. Force-stop and reopen, then verify the pending item after session restoration.
4. Reconnect and verify one matching server entry, including after retry. Confirm the snapshot refreshes. Test a lost response and archived category separately with controlled fixtures.
5. Repeat offline entry, review the sign-out warning, then sign out retaining pending data. A second authorized test account must see neither the original snapshot nor pending row. Reauthenticate as the original owner and verify exactly one posting.
6. Check the compiled manifest and backup exclusions. Verify storage failure retains the form on a disposable emulator only. Keep test amounts, credentials, keys and document content out of logs.

### Verify preview storage packaging

In PowerShell 7 run `./scripts/android/Test-LifeOSApkStorage.ps1 -ApkPath <preview.apk> -AaptPath <aapt.exe>` from the repository root. It checks the application ID, disabled backup, compiled cloud and device-transfer policies, and SQLCipher markers across packaged SQLite libraries. Changes in compiled backup rules require review. Verify actual encrypted storage, restart and replay separately on a test device.
