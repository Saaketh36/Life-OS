# Change log

## Unreleased · 14 December 2026

- Finance reports and insights share date controls, a responsive summary and a common scale for monthly income and expenses. Browser CSV export checks include filtered downloads, precision and spreadsheet escaping.
- Home checks reporting-day changes while visible and offers an explicit, aggregate-only Vault status check. Expiry dates stay in the unlocked Vault.
- Android offline expenses saved during replay now trigger a follow-up pass. Owner-specific throttles remain in effect.
- Vault updates include Android picker display names, binary transport compatibility, pending-note retry controls, date review and bounded rendering. Physical verification requires a candidate newer than 041f105d.
- OnePlus CSV selection passed on 644e5b3b. The terminal newline correction and hosted import remain separate acceptance checks.

## 0.1 — 24 November 2026
- Added Phase 0 requirements, architecture, database/API contracts and decision records.
- Added reference-inspired dark/violet design system, complete screen inventory and static wireframes.
- Added authentication/threat model, selective offline design, workflow reliability and vault lifecycle.
- Added dated infrastructure assessment, test strategy and exact Phase 1 acceptance sequence.
- Status at this initial planning snapshot: application implementation, provisioning and deployment had not yet started.

## Intelligent Finance validation update - 26 November 2026
- Owner-confirmed production deployment: backup verified on PostgreSQL 17.12; migrations 001-009 applied and histories aligned. Follow-up hosted RLS/RPC/schema and post-deployment row-count checks remain to be returned.
- Tightened expense-classifier UX so suggested categories require confirmation or manual selection before saving; added regression coverage.
- Improved transaction-detail loading and stale-request handling.
- Latest local validation: TypeScript passed; client tests 62/62; isolated PostgreSQL Finance regression suite passed, including post-migration catalog/security assertions; web export (27 routes) and Android JS export (6.1 MB Hermes bundle) passed.
- No APK build submitted: EAS usage/build APIs were unreachable from the restricted execution environment. No physical-device validation has been completed; the Intelligent Finance milestone remains open.

## Intelligent Finance engineering audit - 27 November 2026

- Fixed Android classifier storage and owner isolation, added whole-phrase matching and unknown-word abstention, and made category choice explicit on new transactions.
- Bounded finance mutations, preserved same-request retries on uncertain responses, and guarded transaction tag writes until tags load.
- Kept report labels and CSV dates aligned, validated page completeness, and moved tag filtering into the history query. Strengthened goal totals and calendar handling.
- Added 14 client regression and synthetic evaluation tests, an isolated recurrence proposal test, an Expo public-key check and a OnePlus 13R regression checklist.
- The fifth preview was submitted before the audit. It remains the baseline for the first physical run. The source fixes require a later, owner-approved preview. See [AUDIT_REPORT.md](AUDIT_REPORT.md).

## Expo SDK 58 dependency compatibility checkpoint - 27 November 2026

- Documented four dependency updates requested by the EAS Doctor check. npm DNS prevented installation and an online Doctor run. Restored the partial manifest edit and verified both npm manifests match their pre-attempt hashes.
- Revalidated the installed set with TypeScript, 76 client tests, an Android Hermes export and a 27-route web export. Target-version installation, lockfile regeneration and online validation remain pending. The host commands are in [PROGRESS.md](PROGRESS.md).


## Expo SDK 58 dependency security review — 27 November 2026
- Confirmed SDK package versions and lockfile: Expo 58.1.0, crypto 58.0.9, FileSystem 58.0.15, Router 58.0.33. Owner-confirmed Expo Doctor 20/20; local offline compatibility check, TypeScript, 76 client tests, Android Hermes export and 27-route web export passed.
- Traced GHSA-g3hv-75wg-m249 to `expo -> @expo/fingerprint@0.22.0 -> minimatch@10.2.6`. This is Expo fingerprint/build tooling. Expo maintainers state the path does not enter production app bundles and retain minimatch 10 due to breaking changes in 11. No unsafe major-version override was added. The moderate build-tooling advisory remains for an Expo-compatible upstream update.
- Owner reports three moderate `npm audit` findings. Agent-side audit retrieval was blocked by npm registry DNS. Sixth APK remains in progress; no build action was taken and this advisory alone does not require a seventh APK.

## Secure Digital Vault kickoff - 27 November 2026
- Added a dependency-free PDF/JPEG/PNG file preflight contract and seven tests for size, extension/MIME matching, signatures and malformed metadata. Uploads remain disabled because no Vault schema, bucket, or API is deployed.
- TypeScript passed and the full client suite passed 83/83. Confirmed Supabase Free storage/egress limits as a candidate; the live plan and usage remain unverified, and the planned app quota must fit below the provider quota. No hosted changes, billing, or build submission occurred.

## Secure Digital Vault local implementation - 27 November 2026
- Added migration 011 for an additive private Vault schema, ciphertext-only storage bucket, owner RLS and controlled quota/reservation/upload/delete RPCs. Added restrictive authenticated/anonymous Storage guards so unrelated broad policies cannot bypass Vault ownership. Migrations 001-010 remain unchanged; nothing was applied to production.
- Implemented client AES-256-GCM envelope encryption, PBKDF2 passphrase wrapping, recovery-key rewrapping, optional native biometric protection, encrypted metadata and notes, document upload/download, folders, search, expiry, previews/export and encrypted backup/restore.
- Added isolated SQL security, ownership, quota and concurrent-reservation regressions plus encrypted service/contract/backup tests. The SQL suite simulates unrelated broad authenticated and anonymous Storage policies. `npm run typecheck` passed, all 108 client tests passed and the complete local PostgreSQL suite through migration 011 passed.
- Extended the existing PostgreSQL 17/TLS-verified backup helper with an opt-in migration 011 preflight, encrypted-data archive checkpoint and read-only postcheck mode. Conflicting migration modes are rejected before database access.
- Android and web exports are blocked because this execution environment cannot reach npm to install the already-locked `@noble/hashes@2.4.0` package. Their exports and actual native/web crypto runtime remain unverified. No production deployment or APK submission occurred. See [PROGRESS.md](PROGRESS.md) for the exact continuation step and full release limits.

## Secure Digital Vault lock-state hardening - 27 November 2026
- Lock now clears all passphrase/recovery and plaintext note/search/edit drafts, decrypted record state, recovery display and pending key/upload buffers. Added a regression test for every sensitive draft setter.
- TypeScript passed, client tests passed 109/109, and the isolated PostgreSQL suite through migration 011 passed again. Android/web exports remain blocked by the missing installed `@noble/hashes@2.4.0` package and restricted npm DNS; no hosted deployment or APK build occurred.
- Secure-note bodies can be created and viewed but are not yet editable. Editing remains incomplete until it can use an idempotent, revision-checked ciphertext replacement lifecycle.

## Secure Digital Vault lifecycle completion - 27 November 2026
- Added resumable cleanup for interrupted permanent deletions. The next authenticated bootstrap reconciles deletion tombstones, removes the owner-scoped object and releases quota only after Storage confirms absence.
- Added encrypted secure-note body editing as a new ciphertext revision. A controlled RPC reserves quota, checks the old note revision, verifies the uploaded ciphertext size and atomically switches the active entry; the previous ciphertext is retained and charged until cleanup completes.
- Hardened crypto adapter cleanup so copied key buffers are wiped on every failure path, including CSPRNG failure; added exact-length CSPRNG validation without fallback.
- Expanded local service, crypto-memory and PostgreSQL regressions for idempotent note replacement, stale revision rejection, interruption recovery, quota accounting and the additional authenticated-only hardened RPC. The current suite is 115/115 client tests; the isolated Finance/Vault PostgreSQL runner passed with 22 RPCs.

## Secure Digital Vault dependency integrity checkpoint - 27 November 2026
- Recorded the mismatch between the owner-verified `@noble/hashes@2.4.0` registry SHA-512 and the existing lock entry; no checksum was edited and no unrelated dependency was changed.
- Added a fail-closed PowerShell repair script that verifies official registry metadata, regenerates only the package lock record through npm, protects unrelated entries, and removes only that package directory when its resolved path is exactly under `node_modules`.
- Added actual Noble SHA-256/PBKDF2 vectors. Current client suite is 115 passed, one skipped pending installation; TypeScript passed. Online lock repair, npm signatures, Android Hermes and web exports remain blocked by agent-side DNS.

## Vault continuation validation refresh - 2 December 2026
- Rechecked local state: the Noble lock entry and lockfile checksum are unchanged, the package is absent, and npm registry lookup still fails with `ENOTFOUND` in the execution environment. The targeted repair script passes PowerShell parser validation; no manual integrity edit was made.
- Refreshed checks: TypeScript passed; 115 client tests passed, one real-package vector test skipped; isolated Finance/Vault PostgreSQL suite passed with exit 0. Android/web exports and native/browser crypto remain unverified pending the owner-host package repair.

## Windows PowerShell 5.1 repair compatibility - 2 December 2026
- Replaced unsupported `ConvertFrom-Json -AsHashtable` package-lock handling with a Node JSON guard that preserves npm's empty-string root package key and verifies that only the Noble integrity field changes after npm resolution.
- Added four local lockfile fixture tests plus a Windows PowerShell 5.1 mocked integration harness covering successful repair and byte-for-byte manifest restoration after a simulated npm failure.
- Validation: TypeScript passed; 119 client tests passed and one actual-package crypto vector test remains skipped; isolated PostgreSQL regressions passed. The actual registry repair and platform exports remain pending the network-enabled host.

## Noble lock metadata comparison follow-up - 2 December 2026
- The owner's prior failed compare restored the regenerated lock before preserving its diff, so its exact output is unavailable. Official package metadata and a published consumer lock for version 2.4.0 with the approved SHA-512 corroborate the `engines.node` update (`^20.19.0 || >=22.12.0` to `>= 20.19.0`) and the added funding URL as npm-generated metadata.
- The guard now accepts `license`, `engines` and `funding` only when their generated values exactly match the npm registry manifest. It still rejects any changed dependency graph, package identity, executable/platform behavior, unknown field or unrelated lock entry, and prints sanitized field-level differences before restoring manifests.
- Six lockfile fixture tests pass. Windows PowerShell 5.1 mocked success and rollback tests pass. Current local checks: TypeScript passed; 121 client tests passed, one installed-Noble vector test skipped; isolated PostgreSQL regressions passed. Actual registry repair and Android/web exports remain pending.

## Digital Vault post-repair validation - 2 December 2026
- Verified the owner-repaired `@noble/hashes@2.4.0` install, lock version, official tarball URL and owner-verified SHA-512; package manifest remains unchanged and the npm lockfile empty root key is preserved. Owner reports npm registry signature verification passed.
- Installed Noble SHA-256/PBKDF2-HMAC-SHA-256 vectors passed. TypeScript passed; all 122 client tests passed with zero skips; isolated local Finance/Vault PostgreSQL regressions passed, including migration-011 pre/post assertions and quota concurrency.
- Android Hermes export passed (3,510 modules; 6.4 MB bytecode) and web export passed (27 static routes). Reviewed Expo Crypto Android and web AES-GCM source formats; native/browser runtime interoperability and physical Android tests remain unverified.
- Documented the DV-01–DV-14 completion matrix, production approval gates, security-review items, and the Vault-only expiry privacy boundary in `docs/architecture/VAULT.md` and `PROGRESS.md`. No production changes, APK build or EAS submission occurred.

## Digital Vault independent security audit — 2 December 2026

- Hardened key invalidation on lock, exact-envelope Android biometric access, recovery acknowledgement, and disposal of stale operation results.
- Added authenticated backup inventory, safe restoration of deleted items without reusing tombstones, browser folder export, and isolated Android preview cache cleanup.
- Added encrypted favourites, unlocked recent audit activity, and a complete-inventory check. Kept expiry information inside the unlocked Vault.
- Hardened the 011 Storage authorization and commit path, quota accounting, and folder lifecycle checks. Added targeted client and PostgreSQL regressions.
- Documented findings, synthetic runtime checks, and owner-only production approval steps in the [Vault security report](docs/architecture/VAULT_SECURITY_REPORT.md) and [release runbook](docs/architecture/VAULT_RELEASE.md).
