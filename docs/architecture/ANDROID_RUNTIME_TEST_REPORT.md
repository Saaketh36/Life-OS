# Android Runtime Smoke Report

**Checkpoint:** 2 December 2026  
**Device:** OnePlus 13R (`CPH2691`), Android 17  
**Installed app:** `com.lifeos.personal`, EAS Android preview Build 9 (`5d5c8f3f-0945-4783-9b58-dcb77f0d9f43`)

This is an evidence-only runtime report, not full release qualification. The historical Build 8 notes below are retained for context; the Build 9 section at the end is the current result. No test Finance records were changed, no setup RPC was reached, and no app data was cleared or uninstalled. No new EAS build was submitted.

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
