# LifeOS V1.0 implementation roadmap

This roadmap records the owner's approved V1 scope and execution order. Work proceeds through implementation, testing and evidence gates. A source change, local export or passing mock does not establish hosted integration or Android runtime readiness. Maintain zero expenditure throughout; do not enable a paid plan, billing method or service.

## Approved V1 scope

- Advanced Finance Manager, including audited transaction/account/category operations, budgets, analytics, reports, recurring schedules and savings goals.
- Hybrid automatic expense classification using personal merchant mappings, explicit keyword rules and classical NLP/ML only. The user can review and correct suggestions; no classification may post or alter a transaction without user confirmation. Protect personal data, explain the selected rule, and allow classification to be disabled/reset.
- Rolling seven-day financial forecast using transparent statistical methods and available owner data. Show data coverage, assumptions and uncertainty; never describe a forecast as a guaranteed balance or financial advice. Do not fabricate predictions when history is insufficient.
- Secure Digital Vault, followed by Phase 4 Smart Reminders & Insights with a lightweight internal rule evaluator.
- Unified Smart Dashboard, Android offline support and synchronization, premium black-and-purple responsive UX, security/performance/regression hardening, free web hosting and final Android release.

### Approved Phase 4 scope — Smart Reminders & Insights

V1 retains budget threshold alerts, upcoming recurring payment reminders, savings goal milestones, low balance alerts, unusual spending insights only where reliable, Vault document expiry and renewal reminders, privacy-preserving notifications, a central Dashboard reminder view, and lightweight extensible internal rule evaluation. Controls belong in Finance, Vault, Dashboard and Settings as appropriate. In-app Dashboard reminders are the central view. Do not promise reliable background scheduling until the selected platform and delivery path are verified.

Defer to V2: a dedicated Automation tab, custom rule builder, complex trigger-condition-action workflows, AND/OR chains, advanced automation execution history, cross-module configurable workflows and AI-powered automation. This is a scope revision, not implementation authorization.

### Proposed Phase 3.5 — Intelligent Statement Import (design only)

Historical statement import for XLSX, XLS, CSV and text-based PDF is a proposal in [STATEMENT_IMPORT.md](STATEMENT_IMPORT.md). It is not approved for implementation until Sol completes the targeted financial-integrity and reconciliation review. Import processing is local until the owner reviews and confirms normalized rows. Do not use OCR, LLMs, paid services or external data processing.

Classical machine learning and statistical forecasting are approved for V1. SLMs, LLMs, Ollama, RAG, agentic AI, Intelligent Digital Vault and advanced ML forecasting are excluded from V1. No module may weaken authentication, RLS, ownership checks, audit history, idempotency or money precision.

## Execution sequence and gates

| Order | Milestone | Completion evidence |
|---|---|---|
| 1 | Advanced Finance Manager finalization | Review migrations 004-009 and schema compatibility; verify safe hosted migration path; test transactions, accounts, categories/tags, budgets, analytics, recurrence, goals and reports; generate actual CSV files on web/Android; verify owner isolation, revisions, idempotency and audit. Hosted and physical-device evidence is recorded separately from local checks. |
| 2 | Hybrid expense classification | Build a deterministic pipeline around user-specific merchant mappings, keyword rules and lightweight classical NLP/ML. Test precision/recall on an owner-controlled labeled set, cold-start behavior, ambiguous/unknown results, privacy, corrections and disable/reset. Suggestions require user confirmation. No paid API, cloud model or external transfer of financial data. |
| 3 | Seven-day statistical forecast | Implement rolling seven-day projections from validated transactions and recurrence inputs using explainable statistical baselines. Add uncertainty/coverage states, sparse-history behavior, timezone and void handling, no-data and delayed-data tests; never silently mix projected and actual amounts. |
| 4 | Secure Digital Vault | Resolve encryption/key recovery and free provider feasibility before enabling sensitive uploads. Implement private scoped storage, size/type verification, quota accounting, immutable object versions, ownership/RLS, deletion/retry, app lock, safe PDF/image handling, encrypted backup and restore tests. Use dummy documents until security and recovery gates pass. If a required service needs paid activation, keep Vault disabled and report the blocker. |
| 4.5 / Phase 3.5 | Intelligent Statement Import — proposal only | Review [STATEMENT_IMPORT.md](STATEMENT_IMPORT.md) with Sol for ledger integrity, reconciliation, duplicates, transfers, atomic import and rollback before implementation authorization. |
| 5 / Phase 4 | Smart Reminders & Insights | Add the approved reminder types with privacy-safe content, deduplication, user controls and an extensible internal evaluator. No configurable workflow engine or reliable background scheduling promise. |
| 6 / Phase 5 | Unified Smart Dashboard | Compose module-owned summaries, actual versus projected finance data, budget progress, centralized reminders, privacy mode and quick actions. Keep module failures isolated, show data freshness, honor reporting timezone and never double count transfers or goal allocations. |
| 7 | Offline support and synchronization | Android-first durable SQLite outbox with owner isolation, stable idempotency keys, retry/needs-attention states and explicit pending totals. Test process death, lost responses, duplicate workers, account changes, sign-out, full disk and recovery. Web remains online-first unless separately verified. |
| 8 | Premium UI/UX refinement | Preserve the black-and-purple system; improve hierarchy, Android touch/keyboard/safe areas, desktop responsiveness, accessibility, loading/empty/offline/error/retry states, charts and export flows. Test small Android and desktop widths, text scaling and TalkBack/keyboard navigation. |
| 9 | Security, performance and regression testing | Run type checks, unit/integration tests, SQL ownership/RLS and concurrency checks, web/Android release exports, dependency/config/secrets review, performance checks and backup/restore drills. Resolve all release-blocking defects; keep P0 Android open until physical validation succeeds. |
| 10 | V1 feature completion and release readiness | Verify every V1 acceptance criterion against actual implementation; check free-tier quotas and failure limits; record known constraints, recovery steps, backup restore evidence and rollback path. No placeholders presented as complete. |
| 11 | Permanent free web hosting | Deploy only to a currently verified permanently free static hosting tier. Confirm no paid plan, billing activation or usage-based charge is possible under the chosen setup; verify HTTPS, refresh/deep links, auth callbacks and owner isolation. If zero-cost cannot be verified, keep deployment blocked. |
| 12 | Final Android release | Verify current zero-cost EAS/free build allowance and existing builds first; submit only one consolidated build. Preserve signing credentials. Install/update on the owner's Android device and test authentication/session restore, every finance module, classification/forecast states, Vault, reminders, dashboard, offline sync, safe areas, background/foreground and crash behavior. Do not close P0 without sufficient physical evidence. |

## Release controls

- Work in sequence and finish each gate before declaring that milestone complete. Independent local work may proceed during an external outage, but do not build new features on an unverified hosted schema contract.
- Apply database changes as versioned, backward-compatible, non-destructive migrations. Inspect live migration history and schema first. Never reset hosted data or change credentials to work around a blocker.
- Use existing EAS project, credentials and environment. Check quota, active/duplicate builds and zero-cost status before submission.
- Keep `PROGRESS.md` current with dated changes, commands and actual results, external blockers, Android evidence and the next executable step.
- No Digital Vault or Smart Reminders & Insights work may be silently omitted from V1. If security, cost or provider gates prevent safe release, record the affected V1 criterion as blocked rather than marking V1 complete.

## Current release gate status (2 December 2026)

- The owner reports that Finance migrations 001–010, matching deployment history, production schema/security checks and the pre-deployment backup passed.
- The fifth Android preview `fb2f102a-af5f-4673-9bb1-709a99c9f13a` is historical and predates the local engineering audit. The owner later installed preview build 8 and observed the Vault setup stall. Build 9 is owner-reported as being submitted; current EAS status is unverified after the CLI DNS failure.
- Stage A completed, migration 011 deployed by the owner, and the owner-confirmed TLS-verified read-only postcheck passed. The postcheck reports preserved Finance/profile and Finance RPC identity, all schema/RLS/RPC/Storage/Vault consistency checks passed, and project Storage inventory 0 bytes/0 objects/0 unverifiable. A read-only CLI check confirms remote migrations 001–011 match local history with no pending migration. Migration files 001–011 are immutable; corrections require migration 012 or later.
- The backup, checkpoint, checksum, Finance preservation baseline, owner-confirmed Free-plan limits and no-overage status remain recorded in [VAULT_RELEASE.md](docs/architecture/VAULT_RELEASE.md). No new backup or postcheck was repeated because no discrepancy was reported.
- The owner reports Android preview build 9 is being submitted for DV-BUG-001 diagnostics. A current EAS status query was blocked by DNS (`api.expo.dev`); build ID, queue state and completion are unverified. Safe stage timings, progress messages and exact-envelope recovery are implemented locally. Do not submit another APK without explicit approval.
- The current milestone remains Secure Digital Vault. Targeted regression tests (24/24, zero skips) and TypeScript pass for the diagnostic/recovery changes. The owner runtime guide and Vault fixtures remain ready. Hosted functional Storage tests and browser runtime are pending; physical setup must be rerun with a later approved diagnostic APK. Keep Android P0 open. Smart Reminders & Insights follows Vault release closure.

### Current preparation checkpoint (2 December 2026)

- The owner approved Phase 4 Smart Reminders & Insights and deferred configurable Automation Engine capabilities to V2. Reminder implementation has not begun.
- Phase 3.5 Intelligent Statement Import is a proposal only and awaits Sol's financial-integrity review before implementation.
- Safe Android runtime scripts and synthetic statement fixtures are prepared without changing application source or dependencies. CSV, XLSX and text-PDF fixtures are present; a binary XLS fixture remains unavailable on this host.

## V2 boundary

Defer configurable Automation Engine features, SLM integration, agentic personal assistant, Intelligent Digital Vault, RAG and advanced ML forecasting. Do not begin detailed V2 planning or model selection during V1 implementation.

## 12 December 2026 — historical checklist

- [x] Vault Android crash source correction and static regression
- [ ] Fixed APK and full Vault runtime acceptance
- [ ] Statement Import implementation verification, isolated 012 regression, device/browser tests and approved deployment
- [x] Home budget threshold evaluation and session dismissal
- [ ] Remaining reminders, preferences, history and unified dashboard
- [ ] Offline sync, UI polish, hardening and release verification

### Local verification, 12 December

- [x] Isolated PostgreSQL 16.6 suite through draft 012
- [x] Offline Edge extraction of synthetic text PDF and numeric XLSX
- [x] In-app recurring expense and savings milestone evaluation
- [ ] End-to-end import runtime, production approval and physical release checks

- [x] Edge Vault crypto smoke with synthetic keys and wrong-owner rejection
- [x] PostgreSQL post-import edit conflict regression
- [x] Active account zero/negative balance alerts and revision-guarded reminder toggle
- [ ] Configured browser and physical-device acceptance, durable dismissal history, offline queue, release verification

- [x] Device-local Finance dismissal history and restore, synthetic Edge reload test
- [x] Home refresh and on-demand seven-day estimate using the Finance forecast
- [ ] Native persistence acceptance, spending anomaly evaluation and remaining dashboard analytics

- [x] Responsive Home summary and Finance navigation, visible void state and browser draft retention check
- [ ] Physical Android navigation, text scaling and keyboard acceptance on the updated screens

### 13 December · local engineering

- [x] Android expense outbox and dated Finance snapshot implementation, pending totals and sign-out review
- [x] Seven local SQLite replay and failure scenarios
- [x] Home spending review with a conservative comparison of closed months
- [ ] Verify owner changes and forced storage errors without risking user data
- [ ] Configured runtime and release gates above remain open

### 13 December · physical and local integration evidence

- [x] OnePlus 13R signed-in Home, Finance and Vault tab selection
- [x] SQLite restart, committed-response loss and replay against isolated PostgreSQL
- [x] Quick Add amount visible on three actions at two exported web widths
- [ ] Android recovery and cross-client compatibility
- [x] OnePlus offline expense persisted through restart and synced as one posted test record
- [ ] Verify owner isolation, storage failure and account changes on device

### 13 December · recovery and device smoke tests

- [x] Existing preview opened all ten Finance routes and forecast details on OnePlus
- [x] Synthetic login retry without password replay, stale Vault refresh and import rollback recovery
- [x] Preview manifest disables backup and packaged SQLCipher markers are present for all four ABIs
- [x] Preview 6f702a53 compiled, installed with matching hash, retained sign-in and passed all three Quick Add keyboard checks
- [x] Native Vault setup completed in preview 6f702a53 through server initialization and owner-confirmed recovery key display

### 14 December · Statement Import native review

- [x] Verify synthetic PDF and XLSX mapping and row count with the OnePlus WebView worker
- [x] Check picker cancellation and background clearing on device
- [x] OnePlus preview 644e5b3b allowed CSV selection and displayed all six columns
- [ ] Verify local terminal newline fix in a future preview
- [x] Complete authorized hosted import acceptance after migration and backup approvals

- [x] Owner verified repeated Vault locking and passphrase unlock on tab changes and app reopen on OnePlus 644e5b3b

### 14 December · pre-release checks after the picker build

- [x] Verify actual UTF-8 CSV export and account/category/date filters in local Edge using synthetic Finance rows
- [x] Check Vault PDF, PNG and Unicode note with isolated browser Storage, interrupted response, manual retry and cleanup
- [x] Verify expiry review stays in the unlocked view and cancellation sends no metadata update
- [x] Compare monthly income and expense bars on a single scale and hide results when report dates change
- [x] Verify binary transport on Android in a candidate newer than 041f105d (PDF and JPEG on 78dbac37)
- [x] Complete authorized hosted synthetic PDF and JPEG transfers and post-cleanup inventory. See the Android runtime report.

## 21 December 2026 · Release verification

- [x] Verify migration 012 against the private checkpoint, then exercise the hosted import API with a disposable owner and confirm cleanup.
- [x] Test Vault credential rotation and recovery in the isolated browser, including an exact note export.
- [x] Check classification rule isolation across two concurrent synthetic browser sessions.
- [ ] Verify the final Android candidate on the target phone. See [current acceptance](LIVE_PROGRESS.md).
- [x] Published the web client with owner approval at https://lifeos36.vercel.app. Final device acceptance remains open.

## After V2 Phase 1

- [ ] Revisit free personal account password recovery by email. Review provider options and test delivery only when resumed. This is separate from Vault recovery.
