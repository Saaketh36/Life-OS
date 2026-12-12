# LifeOS Android Runtime Helpers

Windows PowerShell 5.1-compatible, package-scoped diagnostics for the authorized LifeOS Android device. Build 9 was verified and installed in place for the 2 December 2026 runtime investigation; sanitized startup, UI, navigation and Vault timing checks were run. These scripts never uninstall LifeOS or clear its data.

## Safety rules

- Default ADB path is `C:\Projects\LifeOS\platform-tools\adb.exe`; pass `-AdbPath` if it changes.
- Connect and authorize exactly one device or pass `-Serial`. Scripts do not print serials.
- Install is refused unless Android SDK `aapt` can verify the APK package is `com.lifeos.personal` and that package is already installed. Installation uses `adb install -r`; Android enforces signing compatibility.
- Google Android Build Tools 37.0.0 `aapt.exe` is available locally at `C:\Projects\LifeOS\.runtime\android-build9\tools\extracted\android-37.0\aapt.exe`; its archive checksum was checked against Google's SDK package index. Add its directory to the current PowerShell `PATH` when using the installer.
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
