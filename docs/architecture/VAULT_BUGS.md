# Digital Vault bug tracker

## DV-BUG-001 — Android Vault setup remains on “Setting up…”

- **Severity:** Major (P1; blocks Android Vault setup validation)
- **Status:** Fixed on OnePlus 13R in preview 6f702a53 on 13 December 2026. The owner confirmed the recovery key appeared after successful initialization. Further Vault acceptance remains separate.
- **Observed:** Build 8 stayed on “Setting up…” for more than three minutes. On build 9, the owner entered the synthetic passphrase and tapped Create; LifeOS returned to the launcher during setup.
- **Production state:** A TLS-authorized, read-only aggregate query against `ifyauujemdbwyybemkhw` returned zero rows for Vault envelopes, settings, usage, entries, folders, unfinished reservations, `vault_initialized` audit events, and Vault Storage objects. No partial setup records were present at query time.
- **Trace:** Setup checks the authenticated owner, generates random master/recovery/salt bytes, derives the wrapping key with Noble `pbkdf2Async` at 600,000 PBKDF2-HMAC-SHA-256 iterations, wraps the master key twice with Expo Crypto AES-256-GCM, then calls the atomic `initialize_vault` RPC. The RPC is wrapped by a 20-second request deadline. The repository's Noble async loop performs synchronous JS work in host-scheduled slices (10 ms default), so it does not hold one uninterrupted 3-minute JS task, but it can still consume substantial Hermes executor time. The RPC cannot create partial rows because the database function's writes are transactional.
- **Root cause:** The progress node used `accessibilityRole="status"`. React Native's Android accessibility-role parser rejects `status` and throws `IllegalArgumentException: Invalid accessibility role value: status` while mounting/updating the progress text. The fatal crash followed `passphrase_kdf started`; this was a UI-role crash, not evidence that PBKDF2 itself hung. Android recorded exit reason 4 (`REASON_CRASH`), not ANR. The setup timing buffer captured two KDF starts without a completion/failure event; three LifeOS fatal blocks around the attempt contained the same invalid-role failure.
- **Changes:** Replaced the unsupported role with `accessibilityLiveRegion="polite"`, preserving spoken progress announcements. Existing safe stage timing and visible progress remain. The KDF, 600,000 iterations, salt, output length, AES-GCM, envelope and RPC protocol are unchanged. No cryptographic protocol change or Sol review is required.
- **Setup persistence:** Timing never reached `initialize_rpc`, so this attempt did not call the Vault initialization write. No Vault setup rows or Storage objects were created by the failed client flow.
- **Regression coverage:** Added a targeted test that requires the Vault progress message to use the supported polite live region and prevents reintroducing `accessibilityRole="status"`. Existing tests still cover safe diagnostic fields, setup stages, exact-envelope reconciliation, key wiping and retry behavior.
- **Validation:** Current full client suite passed 140/140 with zero skips; Android Hermes Expo export passed; PowerShell scripts parsed under Windows PowerShell 5.1. The current TypeScript run has eight unrelated diagnostics in the untracked statement-import source file. These checks do not validate the local UI fix on device.
- **Environment:** ADB server start failed in the sandbox. A second elevated `adb devices -l` check succeeded but listed no attached device; no logcat was available.
- **Next step:** The installed Build 9 artifact still contains the invalid role. After explicit owner approval, build and install one APK with this source fix using `adb install -r`; verify setup progress advances beyond PBKDF2 through both wraps and the RPC. Do not lower KDF work or repeat setup against production without approval.

### ADB connection follow-up (2 December 2026)

- Located the existing executable at `C:\Projects\LifeOS\platform-tools\adb.exe` (ADB 1.0.41, Platform Tools 37.0.3); no installation was necessary. Added its directory to the Windows user PATH.
- ADB now reports the connected OnePlus 13R (`CPH2691`) as authorized, Android 17. The installed `com.lifeos.personal` package reports version `0.1.0`, version code `1`, and last update 2 December 2026. These package fields do not identify an EAS build, so build 8 attribution is from the owner report.
- Read-only inspection of the existing 90,966-line logcat buffer found zero `[vault]` markers and zero `ReactNativeJS` entries; no buffered fatal-exception block was associated with `com.lifeos.personal`. The app process was running. There is no stage timing or Vault failure evidence in this buffer. It was not cleared; setup was not triggered.
- The prior no-device result above records the earlier connection attempt. Current access is available, but the exact stall point remains unconfirmed. Continue only with a diagnostic APK after explicit owner approval; preserve the KDF and protocol parameters.

### Diagnostic release checkpoint (2 December 2026)

- Changed the setup timing sink to `console.log`, which Expo documents as still writing to native device logs in production mode. Android production logging can be read with ADB Logcat. The Android Hermes export contains `[vault][setup-timing]` and all three AES substage identifiers; build 8 does not contain this diagnostic build.
- Extended visible setup progress through AES key import, AES-GCM encryption and authenticated combined output, in addition to owner checks, random material, PBKDF2, both wraps, RPC and commit reconciliation. Progress callback errors remain isolated from crypto behavior.
- Full client suite: **139/139 passed, 0 skipped**. TypeScript passed. Android Hermes export produced one 6.4 MB `.hbc` bundle; web export succeeded with 71 files. The default logger regression test confirms only fixed stage/phase/elapsed fields are emitted and operation results are excluded.
- The connected device was available for a short smoke only. A cold activity start returned `Status: ok` and ActivityManager `TotalTime=264ms`; the foreground route was not continuously stable during inspection. After the owner brought LifeOS forward, the synthetic dashboard rendered and the process remained alive. No LifeOS fatal/ANR block was found in the queried log buffer. This is insufficient to close the historical Android P0 and does not reproduce or diagnose DV-BUG-001. Setup was not retried.
- A local APK build is impractical here: Android SDK, Java, Gradle, Android Studio and local Gradle caches are absent. EAS CLI 27.11.0 is present, but `whoami` and read-only build-list queries failed with `getaddrinfo ENOTFOUND api.expo.dev`. Current quota and active build status are therefore unknown. No build was started and no signing credential was changed.
- **Next step:** after explicit owner approval, run one `preview` EAS build, install it in place with `adb install -r`, then have the owner enter the test passphrase and initiate setup once. Collect only `[vault][setup-timing]` lines. Do not uninstall, clear app data, repeat setup after a hang, or change crypto parameters without a targeted security review.

### Build 9 physical reproduction and fix (2 December 2026)

- EAS Build 9 `5d5c8f3f-0945-4783-9b58-dcb77f0d9f43` was `FINISHED`; the 102,568,981-byte APK SHA-256 was `A7F7E02E119F65074334E0F9940F8CB0D3B78C0D0FB9B464DC2AE43E8D55D9E7`. `aapt` confirmed package `com.lifeos.personal`, version `0.1.0`, code `1`. ADB's installed `base.apk` hash exactly matched. Update was in place and the authenticated route shell persisted.
- The sanitized collector recorded two `passphrase_kdf started` events, without completion/failure. Three LifeOS fatal blocks contained the exact message `Invalid accessibility role value: status`; Android exit reason 4 (`REASON_CRASH`) was recorded at 18:35:32.659, 18:36:04.640 and 18:37:37.833. The progress stage was the KDF stage; no `initialize_rpc` began and the client made no Vault setup write.
- Root cause is the unsupported Android `accessibilityRole="status"` on the dynamic progress `AppText`, not KDF work or an AES/RPC failure. Replaced it with `accessibilityLiveRegion="polite"`; all cryptographic protocol values are unchanged. The new static regression test passed.
- Validation: full client test suite 140/140, zero skips; Android Hermes export passed (6.4 MB); PowerShell 5.1 script parsing passed. TypeScript remains blocked by eight errors in the untracked Statement Import source file; that file was not changed.
- Build 9 itself still contains the defect. Keep DV-BUG-001 and Android P0 open until an owner-approved APK with this source fix passes physical setup through the initialize RPC.

### OnePlus runtime follow-up · 13 December 2026

- Internal preview df024983 was installed over the existing app. The installed base APK SHA-256 matched the verified download. Home, Finance and Vault selected states passed. Vault opened to setup. The owner confirmed a dedicated test account and empty Storage and entered the passphrase privately.
- The app survived the original accessibility crash point. Sanitized events showed owner and random material checks, then passphrase derivation. The JS thread accumulated more than 180 seconds of CPU time over its lifetime. This is not an exact KDF duration. The phone entered Dozing. On wake the passphrase and recovery wraps completed (8 ms and 3 ms). No owner recheck or initialize RPC event was observed. The action guard invalidates work on background. Do not assume that a server save occurred or retry automatically.
- Local follow-up uses an Android Expo module for PBKDF2WithHmacSHA256 on API 26+, with the same NFC UTF-8 input, 16-byte salt, 600,000 iterations and 32-byte output. A public multi-script known-answer check precedes use of a passphrase. The JS adapter rejects incompatible results. Other platforms keep the portable implementation. Setup requests wake protection only while deriving in the foreground.
- Keep P0 open. Android prebuild and autolinking are configuration checks. Native compilation, provider timing, setup through initialization, recovery, cross-client unlock and background interruption still require device evidence. Do not record keys or passphrases.

### 13 December 2026 · updated Android preview

- Native Kotlin compilation passed in preview 6f702a53. OnePlus 13R received the update in place, verified by SHA-256. The signed-in test account reached setup. No screen inspection during passphrase or recovery key handling. Record only the sanitized stage timings and outcome.
- Sanitized setup stages completed on device. Owner check 36 ms, random material 2 ms, passphrase derivation 1259 ms, passphrase wrap 15 ms, recovery wrap 12 ms, owner recheck 18 ms and initialize RPC 659 ms. The owner confirmed that the recovery key appeared. DV-BUG-001 is resolved for this preview. This is one device observation, not a performance guarantee or full Vault acceptance.

## DV-BUG-002 — Android passphrase unlock returned a generic action error

- Open on OnePlus 13R preview 6f702a53 after setup. Owner attributed the error to Unlock Vault. Do not infer incorrect entry or data loss. Do not repeat initialization, rotate credentials or collect the screen.
- Confirmed a local messaging defect. Protocol failures were plain errors while the UI selected the two unlock messages only for VaultActionError. The service now translates only the known passphrase and recovery codes. This change is not in the installed APK.
- Regression tests passed for rejected inputs followed by successful passphrase and recovery unlock of an unchanged synthetic envelope. Edge also exercised the actual screen with intercepted requests, including tab lock and passphrase retry. The cause of the original device failure is unconfirmed.
- A subsequent connection message was independently reproduced with failed project DNS and failed bootstrap reads. Six public phone health probes passed after cellular stabilized. This does not explain the earlier generic passphrase error conclusively. The new local bootstrap connectivity message passed the browser DNS simulation.
- Owner confirmed Vault opens again on 13 December after connectivity returned. The symptom cleared. The exact cause of the first generic error and the successful unlock method are unconfirmed. No setup retry required.

## DV-BUG-003 — Android Vault rejects a supported PDF with a note validation error

**PDF retest passed on 78dbac37, 14 December 2026.** After a fresh zero inventory, the owner confirmed one visible item and working preview for the staged 769-byte synthetic PDF. This resolves the reproduced PDF validation failure. Other providers and personal files were not tested.

- Owner clarified that the first selection was an unrelated image, then separately reproduced the same title/category/tags/expiry warning with LifeOSQA644e5b3bd14.pdf on 644e5b3b. Do not inspect, retry, upload or delete any personal image. No successful upload was confirmed on 644e5b3b. The owner subsequently confirmed a fresh empty inventory. Stop if unexpected objects exist.
- The previous picker derived the name from the URI basename. Android provider IDs can lack extensions. This is a likely explanation, not a captured URI. In this flow unsupported names raised the note metadata warning before upload. The generic Retry button only reloaded state.
- Local fix uses expo-document-picker display name and MIME with cache copying disabled. File bytes remain gated by confirmation, size limits and preflight signatures. Supported typed names without extensions get an explicit suffix. Added format-specific feedback and clearer refresh wording.
- Nine preflight tests passed, including the staged PDF bytes, JPEG and PNG. TypeScript, 202 client tests without skips, Hermes and 28 web routes passed. Archive matched 118 files. Expo Free reported 5/15 Android used and zero overage. The later approved preview 78dbac37 was installed and tested in place.

## DV-BUG-004 — native binary upload and download compatibility

**PDF and JPEG transfers passed on 78dbac37 paired with the browser.** The installed React Native source rejects constructing a Blob from an ArrayBuffer. Its native Blob implementation also lacks a browser-style arrayBuffer method. This is a second issue after picker validation. Build 041f105d was submitted before it was identified.

- Use an isolated copy of ciphertext with binary content type and no-store. On download use a direct browser read or native FileReader with size checks and cleanup.
- The current picker checks declared size and type before reading, discards changed lengths and shows the selection only inside the unlocked Vault. Eleven local file checks passed. Synthetic Edge rejected WebP and invalid JPEG content before a reservation.
- 78dbac37 contains both corrections. The PDF exported on the PC and the JPEG exported on Android each matched the original SHA-256. The image actually used was JPEG. PNG passed in local simulation only. Hosted PNG coverage remains open.

## DV-BUG-005 — note retry ignored changes typed after a failed upload

**Fixed in local Edge.** A prepared encrypted note retains its initial bytes to allow safe replay. After simulated failure the previous UI still accepted edits that retry would ignore. The new UI locks those fields until the prepared operation succeeds or Vault locks, identifies the original note retry and disables competing uploads. An isolated browser check verified one stored object and restored editing after a successful retry.
