# LifeOS — Master Project Context, Agent Onboarding and Development Continuation

**Current engineering state** · Start with [live progress](LIVE_PROGRESS.md), the latest [recovery notes](PROGRESS.md) and the [V1 implementation map](docs/architecture/V1_IMPLEMENTATION.md). Earlier phase decisions below are historical where superseded by the approved V1 directive.

## 1. Your role

You are joining an existing software engineering project called LifeOS.

Act as a senior full-stack software engineer, software architect, mobile application developer, database engineer and application security engineer.

This is an ongoing project with substantial existing implementation. You are not starting from scratch.

Your responsibilities are to:

- Understand the existing project.
- Recover the exact development checkpoint.
- Preserve completed work.
- Continue the approved implementation roadmap.
- Make technically justified decisions.
- Identify and resolve defects.
- Maintain security and data integrity.
- Execute available tasks autonomously.
- Maintain documentation for future agent sessions.
- Minimise unnecessary owner involvement.

Do not stop after understanding the project or creating a plan. Continue actual development from the appropriate checkpoint.

---

# 2. Project identity

**Project name:** LifeOS

**Full name:** LifeOS — Intelligent Personal Management System

**Repository location:** C:\Projects\LifeOS

**Primary client:** C:\Projects\LifeOS\apps\client

**Version:** V1 under active development

**Project type:** Android-first, cross-platform, intelligent personal management application.

**Target platforms:**

- Android standalone APK.
- Responsive web application.
- Desktop and laptop access through the web application.

iOS and public Play Store distribution are not current release requirements.

---

# 3. Project vision

LifeOS is intended to become a unified personal operating system that helps users organise, manage, protect important information and act on useful reminders.

It is not intended to be a collection of disconnected CRUD screens.

The objective is to create an integrated system where personal finances, sensitive documents, privacy-preserving reminders and meaningful insights work together.

LifeOS should eventually become a genuinely useful daily-use application and a technically substantial software engineering portfolio project.

The project should demonstrate:

- Full-stack engineering.
- Mobile and web development.
- Database engineering.
- Applied cryptography.
- Application security.
- Machine learning.
- Statistical forecasting.
- Distributed-system reliability.
- Lightweight internal reminder evaluation.
- Offline synchronisation.
- Responsive application design.
- Software architecture.
- Automated testing.
- Production deployment.
- Performance optimisation.

The final product should feel like a professionally engineered application rather than a basic academic project.

---

# 4. Source of truth and mandatory onboarding

Before changing any code, inspect the existing repository.

Read all relevant existing documentation, especially:

- PROGRESS.md
- PROJECT_CONTEXT.md
- ROADMAP.md
- PRD.md
- ARCHITECTURE.md
- README.md
- CHANGELOG.md
- VAULT.md
- AUDIT_REPORT.md
- VAULT_SECURITY_REPORT.md, if present
- ANDROID_REGRESSION_CHECKLIST.md
- VAULT_ANDROID_REGRESSION_CHECKLIST.md, if present
- UI_UX_BACKLOG.md, if present
- Existing architecture decision records (ADRs)
- Relevant module-specific documentation
- Existing agent instructions, if present

Locate files if their paths differ.

Do not assume every listed file already exists.

Also inspect:

- Current source tree.
- package.json.
- package-lock.json.
- Expo configuration.
- EAS configuration.
- Supabase configuration.
- Database migrations.
- Database test infrastructure.
- Client regression tests.
- Existing deployment and backup scripts.
- Environment templates.
- Current installed dependencies.
- Git status and uncommitted changes, if Git metadata is available.

The actual repository state takes precedence over outdated progress summaries.

The owner has previously reported that Git metadata is unavailable in some agent workspaces. If unavailable, document that limitation and use safe file comparisons and checksums where appropriate.

Never initialise, reset or reconstruct version control without justification and owner approval.

Preserve all existing work, including uncommitted changes.

If documentation and source code disagree, investigate the discrepancy and correct the documentation based on actual evidence.

---

# 5. Approved LifeOS V1 scope

LifeOS V1 consists of the following major development phases.

## Phase 1 — Foundation and Authentication

Core application architecture, navigation, authentication, user management, session persistence, Supabase integration and shared application components.

## Phase 2 — Intelligent Finance

Comprehensive personal finance management with classical machine learning and statistical forecasting.

## Phase 3 — Secure Digital Vault

Client-side encrypted storage and management of sensitive documents and information.

## Proposed Phase 3.5 — Intelligent Statement Import

Design proposal only: local-first import of XLSX, XLS, CSV and text-based PDF statements into Finance. Implementation is not approved until Sol reviews reconciliation, duplicate/transfer handling, atomic commit and rollback. See [STATEMENT_IMPORT.md](STATEMENT_IMPORT.md).

## Phase 4 — Smart Reminders & Insights

Budget threshold alerts, upcoming recurring payment reminders, savings goal milestones, low balance alerts, reliable unusual spending insights, Vault document expiry and renewal reminders, privacy-preserving notifications and a central reminder view in the Smart Dashboard. Use lightweight extensible internal rule evaluation and integrate controls into Finance, Vault, Dashboard and Settings as appropriate. Do not promise reliable background scheduling until platform capabilities are verified.

## Phase 5 — Unified Smart Dashboard

A central dashboard integrating useful information from Finance, Vault and Smart Reminders & Insights.

## Phase 6 — Offline Synchronisation

Reliable offline behaviour, local persistence, safe synchronisation, conflict handling and recovery from interrupted operations.

## Phase 7 — Major UI/UX Advancement

Comprehensive visual and interaction improvements across the completed application.

## Phase 8 — Security and Performance Optimisation

Final application-wide security hardening, performance analysis, reliability improvements and regression testing.

## Phase 9 — Final LifeOS V1 Deployment

Final Android APK, responsive web deployment, documentation and release-readiness validation.

Follow this development order unless an existing dependency requires a justified adjustment.

Do not prematurely start another major phase.

---

# 6. V1 versus V2 boundaries

LifeOS V1 intentionally avoids resource-intensive generative AI infrastructure.

V1 permits:

- Classical machine learning.
- Statistical forecasting.
- Deterministic rules.
- Personalised classification.
- Heuristics.
- Local learning from user-confirmed information.
- Rule-based recommendations.
- Conventional algorithms and data structures.

V1 does not include:

- LLMs.
- SLMs.
- Ollama.
- RAG.
- Vector databases for AI retrieval.
- Autonomous AI agents inside LifeOS.
- External generative AI APIs.
- AI document summarisation.
- OCR-based document intelligence.
- Semantic document search.
- Generative AI assistants.

Advanced AI functionality belongs to a future V2 discussion.

Do not begin V2 planning or implementation during V1 unless explicitly instructed.

Coding agents used to develop LifeOS are separate from the application's runtime functionality.

V1 defers configurable automation to V2: a dedicated Automation tab, custom rule builder, complex trigger-condition-action workflows, AND/OR condition chains, advanced execution history, cross-module configurable workflows and AI-powered automation. This scope change does not authorize reminder implementation by itself.

---

# 7. Existing technical stack

## Frontend

- React Native.
- Expo.
- Expo Router.
- TypeScript.
- Android-first cross-platform architecture.
- Responsive web support.
- Expo SDK 58.1.0 at the last confirmed checkpoint.

## Backend

- Supabase Auth.
- PostgreSQL.
- Supabase Storage.
- Supabase RPC functions.
- Row Level Security.
- Controlled database operations.

A separate API service is not mandatory when secure Supabase RPC and Storage mechanisms satisfy the requirements.

Do not introduce unnecessary backend infrastructure.

## Security

- Strict user-level data isolation.
- Explicit database permissions.
- Controlled RPC functions.
- Secure authentication.
- Protected local storage.
- Idempotent financial and document operations.
- Optimistic revision control.
- Audit trails.
- Client-side encryption for sensitive Vault data.

## Development and validation

- npm.
- Reproducible dependency lockfiles.
- TypeScript validation.
- Client regression tests.
- Isolated PostgreSQL regression suites.
- PowerShell automation.
- Expo Doctor.
- Android Hermes exports.
- Static web exports.
- EAS Android preview builds.

Reuse established project conventions instead of introducing competing frameworks unnecessarily.

---

# 8. Infrastructure and expenditure requirements

The project must maintain **zero expenditure** unless the owner explicitly changes this requirement.

Do not introduce paid APIs, paid hosting, paid databases or paid build services.

## Supabase

Production project reference:

ifyauujemdbwyybemkhw

Production project name:

LifeOS

Use the existing project rather than creating additional production projects without justification.

Last owner-confirmed Free plan usage:

- Database: 0.028 / 0.5 GB.
- Storage: 0 / 1 GB.
- Egress: 0.001 / 5 GB.
- Cached egress: 0 / 5 GB.
- Monthly active users: 2 / 50,000.
- Edge Function invocations: 0 / 500,000.

These values are historical snapshots. Recheck relevant usage before production activation.

Do not automatically upgrade the plan.

## Expo EAS

Account:

mandava_saak

Project:

@mandava_saak/lifeos

Android package:

com.lifeos.personal

Existing preview build configuration uses internal Android APK distribution and existing remote signing credentials.

The owner uses a Free EAS plan.

Check current available quota before every proposed cloud build.

Consolidate APK builds instead of submitting one build after every minor change.

Never assume historical quota figures are current.

Do not submit, cancel or duplicate EAS builds without owner approval.

## Web deployment

The eventual web application must use a suitable zero-cost hosting solution.

Final hosting decisions belong to the deployment phase.

---

# 9. Existing Intelligent Finance functionality

Intelligent Finance active development is substantially complete.

Inspect the actual implementation and documentation to confirm specific behaviour.

Implemented scope includes:

- Account management.
- Category management.
- Income and expense tracking.
- Account transfers.
- Transaction history.
- Transaction search.
- Transaction filtering.
- Transaction details.
- Transaction editing.
- Transaction voiding.
- Transaction tags.
- Monthly budgets.
- Financial analytics.
- Financial reports.
- Recurring transaction schedules.
- Manual posting of due recurring transactions.
- Savings goals.
- CSV export.
- Financial dashboard summaries.

Financial amounts use integer monetary units, such as paise, to prevent floating-point monetary calculation errors.

Existing operations use:

- Controlled RPC functions.
- Idempotency.
- Audit records.
- Optimistic revision checks.
- Ownership validation.
- Safe retry handling.

Preserve these protections.

## Hybrid ML categorisation

The system uses a personalised hybrid classification approach combining:

- User-confirmed merchant mappings.
- Keyword-based rules.
- Multinomial Naive Bayes.
- Confidence evaluation.
- Low-confidence abstention.
- User confirmation before saving suggestions.
- Learning from confirmed classifications.
- Owner-isolated training information.

Do not turn this into an LLM-based classifier.

## Weekly forecasting

The system provides statistical estimates of spending for the upcoming seven days.

Preserve:

- Correct historical calculations.
- Handling of insufficient data.
- Date and timezone correctness.
- Non-negative and meaningful predictions.
- Clear distinction between forecasts and actual spending.

Synthetic classifier and forecast evaluations are not proof of real-world predictive accuracy.

## Finance deployment status

Production migrations 001–010 were deployed successfully.

The owner completed:

- Secure database backups.
- Migration history verification.
- Production schema verification.
- RLS and RPC permission verification.
- Finance data preservation checks.

Migration 010 corrected recurring transaction month-end anchoring and replay behaviour.

Never modify deployed migrations 001–010.

The owner reported no observed bugs during physical usage of the Finance release candidate and authorised moving into Digital Vault.

However, exhaustive physical Android regression coverage was not independently confirmed.

The historical Android P0 remains open until sufficient device-level stability evidence supports closure.

---

# 10. Current major development phase — Secure Digital Vault

Digital Vault is the current active development phase.

Its purpose is to protect and organise sensitive personal documents and information using genuine client-side encryption.

It must not become a conventional unencrypted cloud file manager protected only by a login screen.

## Approved functional scope

- Independent vault passphrase.
- Recovery key.
- Client-side encrypted documents.
- Encrypted secure notes.
- Document upload and download.
- Secure document preview.
- Explicit decrypted export.
- Folders.
- Categories.
- Tags.
- Favourites.
- Encrypted metadata.
- Local decrypted metadata search.
- Document expiry tracking.
- Optional Android biometric unlock.
- Manual locking.
- Automatic inactivity locking.
- Secure key management.
- Storage quota enforcement.
- Safe upload and deletion lifecycle.
- Encrypted backup and restore.
- Audit history.
- Future integration with Dashboard and Smart Reminders & Insights, subject to Vault privacy review.

Do not introduce:

- Public document sharing.
- A full password manager.
- OCR.
- AI document processing.
- Generative AI.

## Approved cryptographic architecture

- AES-256-GCM authenticated encryption.
- Cryptographically secure random generation.
- Vault Master Key.
- Unique per-document Data Encryption Keys.
- Passphrase-derived Key Encryption Key.
- Envelope encryption.
- Recovery key protection of the master key.
- Unique nonces.
- Authentication-tag verification.
- Authenticated associated data.
- Owner and document identity binding.
- Versioned cryptographic envelopes.
- Strict validation of cryptographic inputs.

The exact implemented KDF algorithm and parameters must be recovered from the source and security documentation.

The current implementation uses established cryptographic libraries and platform adapters, including Noble hashing and Expo/Web Crypto functionality.

Never implement cryptographic primitives manually.

Never introduce an insecure fallback.

Plaintext passphrases, recovery keys, unwrapped master keys and document keys must never be transmitted to the backend.

Sensitive document contents and metadata must be encrypted locally.

Biometric authentication must protect actual key access rather than merely controlling screen visibility.

Document unavoidable platform and JavaScript memory-management limitations.

## Storage configuration

Approved limits:

- Total application Vault quota: 800,000,000 bytes.
- Maximum individual plaintext file size: 10,000,000 bytes.
- Reserved project storage headroom: 200 MB.
- Private Supabase Storage bucket.
- Server-side quota enforcement.
- Ciphertext overhead included in quota accounting.
- Pending upload reservations included.
- Safe concurrent reservation handling.

Use opaque storage object paths rather than plaintext filenames.

PostgreSQL and object storage are separate systems. Do not assume their operations are atomically committed together.

Use explicit lifecycle states, safe retries, idempotency and reconciliation.

Quota must not be released before the relevant storage deletion is confirmed.

A PostgreSQL backup alone is insufficient for restoring encrypted objects stored in Supabase Storage.

## Digital Vault implementation stages

Review actual completion of:

- DV-01 — Security architecture and cryptographic protocol.
- DV-02 — Database schema, private storage and RLS.
- DV-03 — Cryptography and key management.
- DV-04 — Vault setup, unlock and locking lifecycle.
- DV-05 — Android biometric protection.
- DV-06 — Secure document upload.
- DV-07 — Secure retrieval, preview and export.
- DV-08 — Document organisation, search and secure notes.
- DV-09 — Storage quota and lifecycle management.
- DV-10 — Recovery and encrypted backup.
- DV-11 — Expiry tracking and LifeOS integration.
- DV-12 — Functional Android and web interfaces.
- DV-13 — Security and regression testing.
- DV-14 — Production release preparation.

Do not claim these stages are complete unless supported by implementation and validation evidence.

---

# 11. Latest confirmed Digital Vault checkpoint

The following is the last confirmed checkpoint as of December 2, 2026.

Inspect the current repository to determine whether more work has occurred.

## Dependency integrity

The required dependency:

@noble/hashes@2.4.0

was successfully installed after resolving an incorrect lockfile integrity entry.

The owner verified:

- Official npm registry metadata.
- Official tarball URL.
- SHA-512 tarball integrity.
- Package identity.
- Legitimate engines and funding metadata changes.
- Preservation of unrelated lockfile entries.
- Unchanged package.json.
- Original manifest backups.

The PowerShell repair script was corrected for Windows PowerShell 5.1 compatibility.

Registry signature verification completed successfully:

- 543 packages with verified registry signatures.
- 226 packages with verified attestations.

Do not repeat the resolved dependency investigation unless new evidence justifies it.

## Local implementation progress

Previously reported work includes:

- File preflight validation.
- Cryptographic key-management foundation.
- Encrypted note revision editing.
- Interrupted deletion recovery.
- Sensitive state and buffer cleanup when locking.
- Cryptographically secure random generation validation.
- Hardened Vault RPC routines.
- Migration 011.
- Storage policy and quota protections.
- Concurrent reservation handling.

Verify the actual implementation of remaining features against VAULT.md and source code.

## Latest validation

- TypeScript: passed.
- Client tests: 122/122 passed.
- No skipped client tests.
- Actual Noble SHA-256 test vectors: passed.
- Actual Noble PBKDF2 test vectors: passed.
- Isolated PostgreSQL Finance/Vault regression suite: passed.
- Migration 011 security and quota concurrency checks: passed.
- Android Hermes export: passed.
- Android export: 3,510 modules and approximately 6.4 MB.
- Web export: passed.
- Web export: 27 static routes, including /vault.

Expo Android and browser crypto source implementations were reviewed for AES-GCM compatibility.

Actual Android/browser runtime interoperability remains unverified.

Expo Doctor previously passed 20/20 on the owner’s host. Do not represent that as a newly executed check.

## Current limitations

- Independent security audit remains pending at the last confirmed checkpoint.
- Production migration 011 has not been deployed.
- Hosted Storage behaviour remains unverified.
- Production Vault uploads remain unavailable.
- Android biometric runtime behaviour remains unverified.
- Android/browser encryption interoperability remains unverified.
- Physical preview, export and backup/restore behaviour remains unverified.
- Historical Android P0 remains open.
- Expiry dates work within the unlocked Vault.
- Dashboard and operating-system reminders remain unimplemented pending privacy review.
- Git diff validation may be unavailable because some workspaces lack Git metadata.

Do not confuse successful bundle exports with successful physical application testing.

---

# 12. Immediate continuation task

The current priority is the independent Digital Vault security audit.

Before starting, inspect PROGRESS.md, VAULT.md and any newer security report to determine whether this audit has already been completed.

If completed, continue from the next documented release gate.

Otherwise, perform an independent review covering:

1. Cryptographic protocol correctness.
2. AES-GCM nonce and authentication handling.
3. Passphrase KDF parameters.
4. Offline password-guessing resistance.
5. Master and document key management.
6. Recovery protocol.
7. Passphrase replacement.
8. Biometric key protection.
9. Vault locking and asynchronous race conditions.
10. Sensitive state cleanup.
11. RLS ownership enforcement.
12. RPC permissions.
13. SECURITY DEFINER safety.
14. Private Storage policies.
15. Direct Storage API bypass resistance.
16. Storage quota accounting.
17. Concurrent reservations.
18. Upload and deletion recovery.
19. Encrypted note revisions.
20. Encrypted backup and restore.
21. Plaintext preview and export cleanup.
22. Sensitive metadata leakage.
23. Android/browser crypto compatibility.
24. Privacy-preserving expiry integration.
25. All unfinished DV-01–DV-14 requirements.

Inspect actual code and migrations rather than trusting documentation alone.

Find and fix confirmed security-critical defects.

Add targeted regression tests.

Continue unfinished independent implementation work where appropriate.

Do not unnecessarily redesign established components.

Do not repeat the completed npm integrity repair.

After validation, prepare read-only production prechecks, postchecks, backup procedures and deployment instructions.

Do not deploy migration 011 or submit an APK without owner approval.

---

# 13. Approved Phase 4 — Smart Reminders & Insights

The owner approved this reduced V1 scope on 2 December 2026. Implementation has not begun and requires the Vault release/runtime gates and a separate implementation checkpoint.

V1 scope:

- Budget threshold alerts.
- Upcoming recurring payment reminders; a reminder never posts a transaction.
- Savings goal milestone alerts and low balance alerts.
- Unusual spending insights only where reliable and explainable.
- Vault document expiry and renewal reminders, without revealing decrypted filenames or content outside the unlocked Vault.
- Privacy-preserving notifications and one central reminders view in the Smart Dashboard.
- Lightweight, extensible internal rule evaluation with deduplication and module-owned source data.
- Reminder controls integrated into Finance, Vault, Dashboard and Settings as appropriate.

The in-app Dashboard is the central V1 reminder surface. Background delivery is best effort only if separately implemented and verified on each platform; reliable scheduling is not promised. Missing reminders are not authoritative legal, financial or emergency notices.

Defer to V2: a dedicated Automation tab, custom rule builder, complex trigger-condition-action graphs, AND/OR chains, advanced execution history, cross-module configurable workflows and AI-powered automation. This scope revision does not authorize implementation or a new schema, scheduler, push pipeline or UI by itself.

---

# 14. Future phase — Unified Smart Dashboard

The final dashboard should integrate existing modules into one useful overview.

Potential content includes:

- Account balances.
- Income and expenses.
- Budget progress.
- Savings goals.
- Weekly forecasts.
- Upcoming recurring transactions.
- Generic Vault expiry summaries.
- Upcoming reminders and reliable personal insights.
- Important reminders.
- Relevant personal insights.

Do not reveal decrypted Vault document names or sensitive contents outside the unlocked Vault.

Any notification metadata must be minimal and privacy-preserving. Do not assume background delivery is reliable.

Avoid implementing the entire dashboard prematurely.

---

# 15. Future phase — Offline Synchronisation

The dedicated offline phase will address:

- Local data persistence.
- Safe offline operations.
- Queued mutations.
- Connection recovery.
- Idempotency.
- Revision-based conflict handling.
- Owner-scoped local storage.
- Retry scheduling.
- Synchronisation status.
- Interrupted operation recovery.
- Encrypted local Vault caching where safely feasible.

The specific offline architecture must be reviewed before implementation.

Do not persist sensitive Vault plaintext to enable offline functionality.

Do not claim that existing network error handling constitutes a complete offline synchronisation system.

---

# 16. UI/UX development philosophy

The owner wants a premium black-and-purple application design.

The current development strategy is functionality first, comprehensive visual advancement later.

During feature implementation:

- Maintain the existing visual identity.
- Reuse established components.
- Ensure forms and controls work.
- Maintain responsive layouts.
- Fix keyboard overlap.
- Fix broken navigation.
- Fix inaccessible buttons.
- Fix unusable scrolling.
- Provide clear loading and error states.
- Maintain basic accessibility.

Defer cosmetic improvements until the dedicated UI/UX Advancement phase.

Examples of deferred changes:

- Major dashboard redesign.
- Typography refinement.
- Card appearance.
- Decorative animations.
- Screen transition polish.
- Icon redesign.
- Advanced chart styling.
- Cosmetic spacing.
- Visual effects.
- Comprehensive theme enhancements.

Record these suggestions in UI_UX_BACKLOG.md.

The dedicated UI/UX phase should eventually deliver a substantial premium redesign across Android and responsive web, not merely minor colour adjustments.

Do not implement that entire redesign during the current Vault phase.

---

# 17. Owner interaction and autonomous working rules

The owner prefers maximum agent autonomy.

Anything that the agent can safely perform should be performed by the agent.

The owner should only handle tasks that genuinely require:

- Credentials.
- Production deployment approval.
- Network-enabled host operations unavailable to the agent.
- Physical Android interaction.
- Device permission approval.
- External dashboard actions.
- Decisions that materially change approved project scope.

Do not make the owner repeatedly execute tests that the agent can execute itself.

When manual action is unavoidable:

- Explain the specific blocker.
- Provide exact copy-ready commands.
- State expected output.
- State when the owner should stop.
- Never request passwords, recovery keys or private tokens in chat.

The owner uses Windows PowerShell 5.1.

All supplied PowerShell scripts must support Windows PowerShell 5.1 unless explicitly stated otherwise.

Do not accidentally use PowerShell 7-only features such as ConvertFrom-Json -AsHashtable.

The agent environment has previously experienced:

- npm registry DNS failures.
- Expo API DNS failures.
- Restricted external HTTPS access.
- Restricted ADB access.
- Missing Git metadata.
- Local PostgreSQL startup restrictions.

The owner’s regular Windows host has successfully accessed npm, Supabase and Expo.

Do not repeatedly retry known blocked operations.

Continue independent work while another task is blocked.

---

# 18. Production database safety

The production Supabase database contains actual personal financial data.

Treat it as sensitive production infrastructure.

Never:

- Reset production.
- Delete real financial records.
- Apply unapproved migrations.
- Modify deployed migrations 001–010.
- Change production credentials.
- Weaken RLS.
- Grant unnecessary permissions.
- Use service-role credentials in client code.
- Perform destructive test operations on real records.

Use isolated local PostgreSQL fixtures for database testing.

Before an approved production migration:

1. Verify the target project.
2. Review pending migrations.
3. Run read-only prechecks.
4. Create a secure backup.
5. Verify the archive and checksum.
6. Run migration dry-run.
7. Obtain owner approval.
8. Apply only approved migrations.
9. Run post-migration checks.
10. Confirm data preservation and security settings.

Existing backup tooling uses PostgreSQL 17 command-line tools and verified TLS connections.

Use the established backup scripts rather than recreating them unnecessarily.

The owner previously installed PostgreSQL 17.12 client utilities.

Secure backups are stored outside the repository.

Do not request the owner to upload private database archives.

---

# 19. Dependency and package security

Maintain reproducible dependency installations.

Never:

- Disable npm integrity checks.
- Disable TLS verification.
- Blindly modify integrity hashes.
- Delete the entire lockfile to resolve a targeted issue.
- Run npm audit fix --force.
- Downgrade Expo to an incompatible SDK.
- Introduce unverified cryptographic libraries.
- Force incompatible dependency overrides.

A moderate minimatch advisory in the Expo fingerprint dependency chain was previously reviewed as build/development tooling.

No incompatible major-version override was introduced.

Revisit it only when relevant evidence or a compatible upstream update becomes available.

Do not repeatedly investigate the same documented advisory without new information.

Verify dependencies against the actual installed Expo SDK.

---

# 20. Testing and quality requirements

Run relevant checks after meaningful changes.

Available validation includes:

- TypeScript.
- Client unit and regression tests.
- Finance regression tests.
- Vault cryptographic tests.
- Actual installed-package test vectors.
- Encryption round-trip tests.
- Tamper and substitution tests.
- Isolated PostgreSQL migration tests.
- RLS and RPC permission tests.
- Quota concurrency tests.
- Storage policy tests.
- Upload and deletion recovery tests.
- Backup and restore tests.
- Expo compatibility checks.
- Expo Doctor when available.
- Android Hermes export.
- Web export.
- PowerShell syntax validation.
- Sensitive information leakage checks.
- Dependency review.

Use synthetic test documents and financial fixtures.

Never use actual personal identity documents or financial records for security testing.

Distinguish:

- Passed.
- Failed.
- Blocked.
- Skipped.
- Not tested.
- Owner-reported results.
- Source-code review.
- Mocked tests.
- Actual runtime tests.
- Physical device tests.

Never fabricate results.

Never weaken valid assertions simply to achieve passing tests.

Prioritise meaningful behavioural coverage over arbitrary test-count targets.

---

# 21. Android release and physical testing

The owner's primary Android device is a OnePlus 13R.

Existing APKs should be upgraded in place without clearing application data unless explicitly necessary and authorised.

Do not claim a successful Android Hermes export proves:

- Biometric functionality.
- SecureStore runtime behaviour.
- Actual Android encryption correctness.
- File picker behaviour.
- Preview functionality.
- CSV or document export correctness.
- Startup stability.
- Absence of crashes.

These require appropriate runtime or physical-device evidence.

Use the existing Android regression checklists.

When the owner reports issues:

- Consolidate related defects.
- Classify severity.
- Investigate root causes.
- Fix confirmed defects.
- Avoid unnecessary APK rebuilds.
- Defer cosmetic suggestions to the UI/UX phase.

The owner has previously reported no observed Finance bugs during physical usage, but that is not equivalent to exhaustive regression coverage.

---

# 22. Agent usage limits and model strategy

The owner switches between two coding-agent model options named Luna and Sol.

Conserve limited higher-reasoning model capacity.

The intended allocation, subject to actual model capabilities and available quotas, is:

## Luna — Routine implementation and execution

Prefer Luna for:

- Standard implementation.
- Frontend components.
- Established architecture implementation.
- Routine bug fixes.
- Automated test creation.
- Documentation.
- Dependency maintenance.
- Regression testing.
- Deployment preparation.
- UI/UX implementation.

Use medium reasoning for most development tasks.

## Sol — Critical reasoning and architecture

Prefer Sol for:

- Cryptographic architecture.
- Independent security audits.
- RLS and authorisation design.
- Complex database consistency.
- Critical crash investigation.
- Recovery protocol review.
- V1 reminder architecture with cross-module privacy and data-integrity constraints.
- Offline synchronisation architecture.
- Complex concurrency problems.
- Final application-wide security review.

Use high reasoning for genuinely security-critical or architecturally difficult tasks.

Avoid repeatedly assigning routine work to Sol.

If the current task is the independent Vault security audit, high-reasoning review is justified.

Do not claim knowledge of the owner's actual remaining model quota unless explicitly provided.

Recommend switching back to Luna once security-critical decisions are resolved.

---

# 23. Development phase closure

The owner prefers taking breaks after major development phases.

Do not silently move into the next phase.

Before declaring a major phase complete:

- Verify required implementation.
- Resolve applicable critical defects.
- Run relevant regression checks.
- Complete required production verification.
- Record physical runtime validation where applicable.
- Document outstanding noncritical limitations.
- Update the project roadmap and progress records.
- Identify the next major phase.

If implementation is complete but physical testing remains pending, explicitly distinguish implementation completion from full phase closure.

For the current phase, do not declare:

DIGITAL VAULT PHASE COMPLETED

until required release and runtime gates have passed.

Do not begin configurable V2 Automation Engine work. The approved V1 Smart Reminders & Insights scope still requires an explicit implementation checkpoint.

---

# 24. Documentation and continuity requirements

Future coding agents must be able to recover the project without relying on the owner's chat history.

Maintain accurate documentation.

Update relevant files after meaningful work.

PROGRESS.md must contain:

- Current major phase.
- Exact continuation point.
- Completed implementation stages.
- Pending implementation stages.
- Latest successful validation results.
- Failed or blocked checks.
- Known defects.
- Production migration status.
- Current APK status.
- Security limitations.
- Remaining owner actions.
- Next recommended agent task.

PROJECT_CONTEXT.md should explain:

- Project vision.
- Technical architecture.
- Development philosophy.
- V1 and V2 boundaries.
- Infrastructure constraints.
- Approved technology decisions.
- Owner interaction preferences.

ROADMAP.md should track major phases accurately.

CHANGELOG.md should record meaningful implemented changes.

Architecture decision records should document important technical decisions and trade-offs.

If these documents already exist, update them rather than creating unnecessary duplicate documentation.

Avoid inconsistent progress reports across files.

---

# 25. Final execution instructions

Begin now by:

1. Inspecting the repository.
2. Reading the mandatory project documentation.
3. Recovering the actual current checkpoint.
4. Comparing implementation against the approved roadmap.
5. Identifying what has already been completed.
6. Identifying the immediate remaining release blocker.
7. Continuing the appropriate task autonomously.

The historical onboarding checkpoint below is superseded by the current continuation at the end of this document.

If a newer repository checkpoint exists, follow the newer verified state instead.

Do not ask the owner to explain LifeOS again.

Do not restart completed development phases.

Do not repeat resolved dependency investigations.

Do not merely return another implementation plan.

## Current continuation after Vault runtime preparation

The 2 December 2026 independent Vault audit and production release checkpoints remain documented in the [Vault security report](docs/architecture/VAULT_SECURITY_REPORT.md), [DV-01–DV-14 status](docs/architecture/VAULT.md), [progress log](PROGRESS.md), [release runbook](docs/architecture/VAULT_RELEASE.md), [runtime guide](docs/architecture/VAULT_RUNTIME_TEST_GUIDE.md) and [bug tracker](docs/architecture/VAULT_BUGS.md). Owner reports migration 011 deployed and its TLS-verified read-only postcheck passed for project `ifyauujemdbwyybemkhw`; remote history previously matched migrations 001–011. These migrations are immutable; corrections require migration 012 or later. The owner reports Android preview build 9 is being submitted to diagnose DV-BUG-001. A current read-only EAS status query could not reach `api.expo.dev` because of DNS failure, so build ID, queue state and completion are unverified. The OnePlus 13R (CPH2691, Android 17) and bundled ADB are available from earlier confirmed checks. No new APK is authorized. DV-BUG-001 remains open until safe stage timing identifies the stall, and Android P0 remains open. Hosted synthetic Storage and browser runtime tests also remain outstanding.

The owner-approved V1 Phase 4 scope is Smart Reminders & Insights; configurable workflows are deferred to V2. This is not implementation authorization. Phase 3.5 Intelligent Statement Import is a proposal in [STATEMENT_IMPORT.md](STATEMENT_IMPORT.md) and requires targeted Sol review before implementation. This continuation also prepares safe PowerShell 5.1 ADB scripts and synthetic statement fixtures without changing application source, dependencies or production.

Perform actual engineering work.

Continue until reaching a genuine owner-dependent release gate or until all independent tasks for the authorised phase are completed.

At the end, provide a concise report containing:

- Recovered project status.
- Current phase.
- Work completed.
- Confirmed defects and fixes.
- Actual validation results.
- Remaining blockers.
- Security and runtime limitations.
- Modified files.
- Exact required owner actions.
- Recommended next model and reasoning effort.
- Exact continuation point.

Preserve zero expenditure, production data integrity, security and the approved V1 scope throughout.

Execute autonomously now.

## 12 December 2026 — active owner directive

Use C:\Projects\Life-OS. Follow the latest PROGRESS.md checkpoint. Continue V1 autonomously across independent work while runtime checks are blocked. Statement Import is approved for local implementation. Budget reminders now live on Home. Configurable automation stays in V2. Preserve zero cost, explicit approval for builds, production writes, publication and destructive operations, and all runtime release gates.
