# Android Runtime Smoke Report

## 2026-12-21 17:06:11 IST · Polar 1.0.0 internal preview 2

- Expo c49083fc-1542-4281-996c-9987c0c0e5c7 at c3afe9a. OnePlus 13R, Android 17, OxygenOS 17.0.0. Package com.lifeos.personal upgraded in place from 0.1.0 without clearing data. APK SHA-256 B3BB19A993884C5FFA1DB467DF191684BAE07E2B29D4C2CDE88E9179581135AA matched installed base. Android backup disabled. SQLCipher markers verified for four architectures.
- Cold activity launch 184, 180 and 192 ms. Warm launch 0 ms on the existing task. These are activity times only. Home retained the signed-in session. Package exit history reported zero crashes and zero ANRs before and after.
- The original navigation probe confused the Finance card and tab. Narrowed selection to Quick Add siblings, tested both orders against duplicate targets. Automated physical traversal interrupted by device lock. Keep runtime acceptance open.
- 0243021 moves Quick Add after Vault on staging. Build 2 retains Quick Add before Vault. No additional build requested.

## 14 December 2026 · 78dbac37 installed on OnePlus 13R

The owner approved the in-place installation. The installed base APK matched the verified hash below. Android 17 retained the signed-in session. App data was preserved.

| Check | Observed |
| --- | --- |
| Startup | Cold activity launches took 183, 174 and 164 ms. Warm launches reported 0 ms on the existing task. These are activity times, not time to interaction. |
| Foreground guard | The first launch check stopped before focus settled. The timer now waits for verified focus after timing and still requires the foreground check. Three runs passed. |
| Navigation | Ten Finance routes reached the expected headings and returned with Android Back. No transaction or import submitted. |
| CSV | The hash-matched 334-byte CSV showed header row 1, rows 2–5 and Date, Description, Reference, Debit, Credit and Balance. Removed only the checked temporary CSV copy. |
| Home | The on-demand forecast exposed its detail link. Vault showed zero used and reserved. This does not verify other buckets or accounts. |
| Stability | No crash or ANR entries in the 16 retained package exit records at this check. |
| Vault | The owner reported a fresh PASS with three zeros. The staged synthetic PDF matched the reference hash. The owner then confirmed one item and a working Android preview. The owner saw the same PDF in the PC browser. Its exported copy matched all 769 bytes by SHA-256. The reverse export was a JPEG, confirmed by the owner. The 752-byte copy in Android Downloads matched the reference SHA-256. No hosted PNG result is claimed. Hash-verified temporary exports and the staged PDF were removed. |
| Secure note | Owner confirmed Android save and visibility on the web. Exact text comparison remains unconfirmed. |
| Cleanup | The owner reported two remaining objects totaling 1,577 bytes with zero unverifiable sizes. The refreshed list showed the test PDF and JPEG. After removing both via LifeOS the owner reported 0, 0, 0 and PASS. |
| Biometrics | Owner enabled and successfully tested biometric unlock. Cancellation, passphrase fallback and enrollment invalidation remain open. |

## 14 December 2026 · preview 78dbac37 · static verification only

[Internal Android preview](https://expo.dev/accounts/mandava_saak/projects/lifeos/builds/78dbac37-37dc-43bd-8da7-779e2f2ab24b) finished. The local copy is output/LifeOS-preview-78dbac37.apk, 128,213,644 bytes. Package com.lifeos.personal, version 0.1.0, code 1.

SHA-256 `B169641A1176EC350089B4BFB0209334037B34261D98FFD1BBCB2D633F860242`

Android backup policy and SQLCipher markers passed for all four SQLite libraries. Six Hermes string markers matched the pre-submission export. The unknown-size guard and expiry review markers distinguish this candidate from 041f105d. These checks do not verify on-device encryption, picker behavior or transfer.

No installation performed. The last verified OnePlus preview is 644e5b3b. Follow the [installation checklist](../../ANDROID_REGRESSION_CHECKLIST.md#installation-and-evidence) after approval and keep the existing Vault. Check the empty Storage baseline before the approved synthetic transfer. Use the current web client for cleanup after confirming the test objects. The APK predates the extra cleanup validation and Cancel-first dialog. Recheck those changes on a future approved build before release.

## 13 December 2026 · OnePlus 13R

Internal preview [6f702a53](https://expo.dev/accounts/mandava_saak/projects/lifeos/builds/6f702a53-d972-4054-ac4a-3cc38105e113) is installed in place. The installed base APK matched the downloaded package by SHA-256. Android P0 remains open for the outstanding checks below.

| Area | Evidence | Result |
| --- | --- | --- |
| Startup | Three cold activity launches took 205, 258 and 170 ms. Existing session restored. Warm starts reused the task. | Passed smoke test. Time to interactive unmeasured. |
| Stability | 16 package exit records. Three crashes dated 2 December, no ANR exits, no new crash recorded since this update. | No recurrence observed during these checks. |
| Navigation | All ten Finance routes opened from Finance, showed the expected headings and returned. | Passed navigation only. |
| Quick Add | Expense, income and transfer amount fields ended at y967 with keyboard top y2037. Back dismissed the keyboard. | Passed at default text scale. |
| Offline Finance | One approved fictional INR 1 expense stayed pending after force-stop and offline restart. Reconnection cleared the queue. Filtered online history returned one matching posted result. | Passed for the dedicated test owner. The test record remains. |
| Vault setup | Derivation took 1259 ms. Initialization took 659 ms. Owner confirmed the one-time key appeared. | DV-BUG-001 resolved for this preview. |
| Vault reopening | Owner reported a generic unlock error, then a connection error. Project DNS failed intermittently. Six mobile health probes succeeded after connectivity returned. Owner confirmed Vault reopened. | DV-BUG-002 needs repeat verification. Do not repeat setup. |
| Backup | Manifest disables backup. Compiled rules exclude SecureStore and include only shared preferences. Four SQLite libraries contain SQLCipher markers. | Packaging passed. Owner isolation still needs a device test. |

### Remaining gates

- Verify repeated lock, recovery and cross-client unlock privately. Retain the documented Storage safeguards.
- Validate offline owner changes and storage failure on an isolated test device. Do not repeat the approved posting.
- Verify the native import worker using synthetic documents before considering migration 012. Do not deploy the draft without approval.
- Test large text, screen reader behavior and the local updates to history, reminders, authentication replay and Vault messaging on a future approved build.

## Historical evidence · 2 December 2026

**Checkpoint:** 2 December 2026  
**Device:** OnePlus 13R (`CPH2691`), Android 17  
**Installed app:** `com.lifeos.personal`, EAS Android preview Build 9 (`5d5c8f3f-0945-4783-9b58-dcb77f0d9f43`)

This is an evidence-only runtime report, not full release qualification. The historical Build 8 notes below are retained for context; the Build 9 section at the end is the result at that checkpoint. No test Finance records were changed, no setup RPC was reached, and no app data was cleared or uninstalled. No new EAS build was submitted.

## Findings register

| ID | Severity | Area | Finding | Status |
| --- | --- | --- | --- | --- |
| DV-BUG-001 | P1 | Digital Vault setup | Build 9 crashed while rendering setup progress because Android rejected `accessibilityRole="status"`. A local source fix uses a polite live region. | Open pending owner-approved APK and post-fix physical validation. |
| ANDROID-P0-LEGACY | P0 release gate | Android stability | Build 9 produced three Java process crashes from the Vault progress accessibility role. The role is fixed in source but has not yet been validated in an APK. | Open. |
| — | — | Other modules | No additional defect was confirmed in this limited check. Most module behavior remains untested on device. | No finding; validation incomplete. |

## Historical Build 8 device evidence

- ADB authorization succeeded. Cold activity launch returned `Status: ok`; ActivityManager reported `TotalTime=264ms` and the host command took 343ms. This is activity launch timing, not verified time-to-interactive: an external picker surface was present during the first inspection.
- After the owner brought LifeOS to the foreground, the Home dashboard rendered with the existing synthetic account view. LifeOS remained running. A warm launch command took 116ms on the host and ActivityManager reported `TotalTime=0` because the task was already active; this is not a screen-load benchmark.
- The queried log buffer contained zero LifeOS-associated fatal/ANR blocks. No prolonged ANR monitor was run.
- ADB UI hierarchy exposed the Home, Finance, Automate and Vault navigation labels. Finance feature navigation and data mutations were not completed. Vault setup was not repeated.
- Temporary screenshots and UI hierarchy files created during inspection were removed. When the system photo picker and later notification shade appeared, no item or notification was selected or acted on; device inspection was stopped until LifeOS was foreground again.

## Historical module evidence from Build 8

| Module | Device result |
| --- | --- |
| Startup and dashboard | Activity launch succeeded; dashboard rendering observed after owner foregrounded LifeOS. Startup/session restoration is not fully qualified. |
| Authentication, profile, settings | Not tested; no sign-out or credential entry was performed. |
| Finance | Synthetic dashboard summary rendered. Accounts, transactions, search, edits, reports, export and cleanup were not tested. |
| Digital Vault | Build 8 setup hang remains open. No repeated setup attempt, upload, biometric prompt or backup operation was performed. |
| Configurable Automation Engine | Deferred to V2 and not part of this smoke. Smart Reminders & Insights are V1 but were not implemented or tested here. |
| Browser and hosted Storage | Not tested in this smoke; prior local-browser attempt was blocked by loopback access. |

## Historical diagnostic APK readiness (before Build 9)

- Diagnostics now use `console.log` with fixed stage, phase and elapsed-time fields. The Android Hermes export contains the `[vault][setup-timing]` marker and the AES substage identifiers. Visible progress covers each setup stage, including AES key import, AES-GCM encryption and combined-output conversion.
- Local validation: client tests **139/139 passed, 0 skipped**; TypeScript passed; Android Hermes export passed (one 6.4 MB bytecode bundle); web export passed (71 files).
- Local APK compilation is impractical because Android SDK, Java, Gradle, Android Studio and local Gradle caches are absent. EAS CLI calls for account and active-build state failed with `getaddrinfo ENOTFOUND api.expo.dev`; current quota and active build status are unknown.
- No APK was built or submitted. After explicit owner approval, use the `preview` EAS profile and install with `adb install -r`; signing compatibility is enforced by Android during the in-place install. The owner must enter the test passphrase on-device and initiate setup once.

## Historical closure checkpoint

Android P0 remains open. DV-BUG-001 remains P1 and blocks Vault runtime validation. No root cause or runtime fix is claimed until a diagnostic APK produces stage-level OnePlus evidence.

## Current continuation note — 2 December 2026

The previous continuation note was superseded by the completed Build 9 test below. The approved V1 scope remains Smart Reminders & Insights, with no promise of reliable background scheduling. The package-scoped runtime scripts are documented in [`scripts/android`](../../scripts/android/README.md).

## Build 9 physical runtime and DV-BUG-001 — 2 December 2026

- **Artifact:** EAS status `FINISHED`, Android `preview`, build ID `5d5c8f3f-0945-4783-9b58-dcb77f0d9f43`, source commit `3f94617b41d6f616ccf8c62c5275fd36fed53789`. APK package identity was verified with Google's Android Build Tools `aapt` as `com.lifeos.personal` (`0.1.0`, version code `1`). APK size was 102,568,981 bytes; SHA-256 `A7F7E02E119F65074334E0F9940F8CB0D3B78C0D0FB9B464DC2AE43E8D55D9E7`.
- **Install and session:** ADB `install -r` performed an in-place update. The device's installed `base.apk` was pulled read-only and matched the Build 9 SHA-256 byte-for-byte; Android therefore accepted the signing identity. The installer command saw a brief USB transport re-enumeration, but the exact candidate bytes were installed. No app data was cleared. The authenticated Home/Finance/Vault navigation shell remained visible after update, confirming the existing test session survived.
- **Startup/navigation:** Three explicit-component cold launches measured 191 ms, 155 ms and 162 ms (`am start -W`); these are activity launch times, not time-to-interactive. Warm launch reports were 0 ms because the activity was already active. Dashboard tab selection passed. Finance was tapped, but the accessibility hierarchy did not expose a selected state; this navigation check is inconclusive rather than a confirmed Finance defect. No transaction values were captured or changed.
- **Setup trace:** Sanitized stage timing recorded `owner_check` at 39 ms, `random_material` at 9 ms, and `passphrase_kdf started`; a further attempt recorded 33 ms, 1 ms, then another KDF start. Neither captured KDF start had a completion/failure event, and no `initialize_rpc` event occurred. The owner reported that submitting the synthetic passphrase returned LifeOS to the launcher. No passphrase, recovery key, encryption key, raw log line or screenshot was retained.
- **Confirmed crash:** Three LifeOS fatal incident blocks at 18:35:32.659, 18:36:04.640 and 18:37:37.833 all contained `Invalid accessibility role value: status`. Android process exit reason 4 is `REASON_CRASH` (unhandled Java exception); it was not an ANR. React Native's Android source maps an unknown accessibility role to `IllegalArgumentException`. The stage progress component was the only Vault node using this unsupported role. The failure occurred as progress moved into PBKDF2, so the timing is not evidence that PBKDF2 caused the crash or exceeded a safe limit. [Android's ApplicationExitInfo reference](https://developer.android.com/reference/android/app/ApplicationExitInfo) defines reason 4 as `REASON_CRASH`.
- **Source fix:** Replaced `accessibilityRole="status"` with `accessibilityLiveRegion="polite"`. This retains accessible progress announcements and does not change KDF parameters or cryptographic behavior. Added a regression test.
- **Local validation:** `npm test` **140/140 passed, 0 skipped**; Android Hermes Expo export passed with one 6.4 MB bundle; the modified PowerShell scripts parsed under Windows PowerShell 5.1. `npm run typecheck` did not pass: eight diagnostics are confined to the current untracked `apps/client/src/features/finance/domain/statementImport.ts` (TS2367, TS2353, TS2740, TS18048 and TS2339); that importer file was not modified. No APK containing the source fix was built or submitted.
- **Remaining runtime scope:** The Build 9 APK still contains the crash. DV-BUG-001 and Android P0 remain open until an owner-approved APK with the fix is tested. Hosted Storage, note/file CRUD, biometric enrollment/invalidation, backup restore, browser interoperability, Finance workflows beyond read-only navigation, and broader Foundation/Auth regression remain untested. No production Vault initialization write occurred because timing never reached the RPC stage.

## 14 December 2026 · native Statement Import

| Check | Preview 6f702a53 |
| --- | --- |
| Text PDF | Local worker displayed six expected headers and four data rows. |
| Excel | Local worker displayed a worksheet with the same mapping and row count. |
| CSV | Disabled by DocumentsUI because the OS used text/comma-separated-values. Retest passed in 644e5b3b below. |
| Cancellation and background | Picker cancellation retained the previous workbook. Backgrounding cleared the review on return. |

The phone returned to Home. All three temporary copies were removed after hash verification. No file was confirmed for import. These checks establish native parsing and review behavior only.

### 14 December 2026 · preview 644e5b3b on OnePlus 13R

The package was updated in place with matching SHA-256 and retained sign-in. Backup policy and SQLite marker checks passed on all four packaged ABIs.

| Check | Observation |
| --- | --- |
| CSV selection | DocumentsUI allowed the synthetic standard CSV. Review recognized the first row and all six column names. Removed the verified copy after leaving review without confirmation. |
| Header list | A terminal newline appeared as a sixth selectable row. The local parser fix passed LF and CRLF tests and awaits future device verification. |
| History | Filters expanded and collapsed. Each status choice and the toggle measured 168 px high at 560 dpi. |
| Home | First two visible reminder buttons had distinct labels and 48 dp height. Neither was activated. TalkBack traversal remains open. |

- 14 December 2026 · Owner confirmed repeated passphrase unlock after switching to Home and returning to Vault, including after closing and reopening LifeOS on preview 644e5b3b. No issue reported. Recovery, biometrics and cross-client testing remain separate.

## 2026-12-20 22:30:03 IST · Preview 78dbac37 follow-up

Owner confirmed biometric cancellation kept the Vault locked, retry succeeded and returning from Home relocked it. On-device merchant, keyword and training example selection passed without saving. Existing classification controls measured approximately 45 dp. EAS archive matched all 125 client files. Free Android quota showed 7 of 15 consumed before the approved preview.

## 2026-12-20 22:48:43 IST · [Android preview ba6ea2a8](https://expo.dev/accounts/mandava_saak/projects/lifeos/builds/ba6ea2a8-50d6-4383-b20f-75d2fa85750a)

EAS completed the approved internal preview from 33b1a71. The downloaded APK is 128,215,828 bytes, package com.lifeos.personal 0.1.0 (1), SHA-256 D5CEC97B362533D4600A64DDA2BD8161C6A916619EDAB8760168D8DB3D4FE277. Backup rules and SQLCipher markers passed for all four packaged architectures. Hermes contained the configured project endpoint and no synthetic endpoint. These static checks do not establish runtime storage protection. The subsequent Quick Add session guard in 10081af is outside this preview.

ADB lost the phone before installation. Resume with the approved in-place update from %LOCALAPPDATA%\LifeOS\runtime\preview-ba6ea2a8.apk after matching the digest and previous device installation. Check installed hash, retained session, Vault lock, navigation, classification and Finance touch targets. Never clear app data.

## 2026-12-20 23:25:28 IST · OnePlus preview ba6ea2a8 installed

The in-place upgrade preserved sign-in. The installed base APK matched the recorded digest. No app data cleared. Home, Finance and Vault reported selected tab state. Vault opened locked. Cold activity times 221, 202 and 173 ms measure launch, not interaction readiness. No crash or ANR reasons appeared in 16 retained exit records.

Expense, income, transfer, merchant, keyword and training example controls measured 168 px high at 560 dpi (48 dp). Keyword selection worked. The keyboard appeared and Back dismissed it. Financial reports loaded. The forecast withheld an estimate because more history was needed. Statement Import survived background and resume, and Back returned to Finance. No financial writes. Private unlock and recovery remain distinct from these checks.

## 2026-12-21 09:49:11 IST · [V1 Android candidate 3f5fc3cd](https://expo.dev/accounts/mandava_saak/projects/lifeos/builds/3f5fc3cd-b041-4d00-8ceb-8d452fc04a0a)

Built from staging 9f312f9 with the internal preview profile. Includes the Quick Add authentication fix. Local output/LifeOS-V1-3f5fc3cd.apk is 128,215,976 bytes. SHA-256 9AC7348C65065968D91A1AD23112860914ED4071F17F700FAE48B18BF5587A6E. Package com.lifeos.personal retains Android version 0.1.0, code 1, target SDK 36. The application version is unchanged, so identify the APK by digest.

Android Build Tools 35 apksigner verified both this candidate and the previous installed preview artifact. The signer certificate SHA-256 matches. The configured endpoint is present and test configuration is absent. Backup policy and SQLCipher markers passed for all four libraries. Expo reported nine of fifteen Android builds used, zero overage. ADB did not detect the phone. No installation or physical acceptance is claimed for this build. Web publication remains deferred.

## 2026-12-21 09:58:31 IST · 3f5fc3cd installed on OnePlus

In-place update retained the signed-in session and app data. The Android helper and separate device hash check matched the approved APK. Three cold activity starts took 179, 172 and 160 ms. These are launch timings only. Tab selection passed for Home, Finance and Vault. Vault displayed its locked screen with the biometric option.

At 560 dpi and temporary font scale 1.3 the four tab controls, three Quick Add options, three transaction types and amount input each measured at least 168 px in both dimensions. Each group stayed on screen without overlapping targets. Keyboard display and dismissal passed. Restored and verified scale 1.0. This measures control bounds, not spoken feedback.

Statement Import displayed the file chooser action and empty history after refresh. History returned after background and resume. Classification targets measured 168 px high and Training example exposed selected state. Financial reports loaded the summary. Forecast withheld an estimate due to limited history. No crash or ANR reason in 16 retained exits. No personal transaction created and no Vault secrets entered.

## 2026-12-21 10:00:00 IST · Finance navigation on 3f5fc3cd

The final pass opened Transaction history, Accounts, Categories, Budgets and insights, Recurring transactions and Savings goals. Each rendered its expected heading without a visible load-error or retry label. Android Back returned to Finance. Together with the previous four routes, all ten Finance destinations opened. Returned to Home. Final installed digest matched, text scale remained 1.0 and the 16 retained exit records contained zero crash and ANR reasons. These are routing and rendering checks. They do not establish financial accuracy, offline owner isolation, assistive speech or device recovery.
