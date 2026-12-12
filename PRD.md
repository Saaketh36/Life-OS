# Product Requirements Document
Version 0.1 planning baseline (24 November 2026); V1 scope amended by owner directives (26 November and 2 December 2026)

Implementation status is recorded in [AUDIT_REPORT.md](AUDIT_REPORT.md) and [PROGRESS.md](PROGRESS.md). Use [ANDROID_REGRESSION_CHECKLIST.md](ANDROID_REGRESSION_CHECKLIST.md) for the physical acceptance checks for the Finance requirements below.

## Executive overview
LifeOS consolidates personal financial records, relevant reminders and private documents into a calm Android-first experience. Its value is fast daily entry and trustworthy retrieval across phone and laptop. The portfolio benefit follows from reliable engineering; it must not inflate product scope.

The initial user is the owner. The product is neither a banking app nor a system of record for legal or emergency deadlines. Availability depends on the selected free services.

## Outcomes and quality targets
- Common expense entry: amount, existing account and category, save; target under 15 seconds in a measured usability check.
- Acknowledged finance operations appear exactly once, with matching balances on both clients after refresh.
- Transfers never inflate income, spending or budgets.
- Dashboard prioritizes balance, this month's spending and the next few reminders; details belong in their modules.
- Keyboard access, TalkBack labels, large text and status text accompany color.
- No privileged credential in a client build; cross-owner access denied by server tests.
- Target usable shell within 3 seconds on a documented midrange Android device and representative connection, measured in release builds. Cold network reads and Render wake time reported separately.
- ₹0 is a target under measured quotas, not a guarantee. No billing activation without explicit permission.

## Prioritized feature specifications
P0 means essential to the named release; P1 means required later in V1; P2 means deferred until repeated use justifies it.

| ID / phase / priority | User need and acceptance behavior |
|---|---|
| FND-01 / 1 / P0 | Owner logs in, restores mobile session, recovers password and signs out; anonymous and second-user requests cannot read owner data |
| FND-02 / 1 / P0 | Shared dark theme, desktop sidebar, mobile bottom navigation, accessible forms and honest empty dashboard; no synthetic balances presented as real |
| FIN-01 / 2 / P0 | Create cash, bank or wallet account with opening balance/date; archive without erasing history; reject entries before opening date |
| FIN-02 / 2 / P0 | Record income/expense using positive paise, owned active account, matching category, occurrence time and optional note; retries yield the same transaction |
| FIN-03 / 2 / P0 | Transfer between two distinct owned INR accounts atomically; reject invalid destination; totals unchanged |
| FIN-04 / 2 / P0 | Search/filter/sort/cursor-paginate history; inspect, edit with revision checks, void with reason; preserve audit trail |
| FIN-05 / 2 / P0 | Rename/archive categories; add personal tags; archived entities remain readable in history and cannot be used for new writes |
| FIN-06 / 2 / P0 | Set monthly overall/category budgets; spending uses posted expenses in reporting timezone; no transfer contribution or double-counting |
| FIN-07 / 2 / P1 | Monthly/yearly summaries, income versus expense and categories; chart totals match source transactions; explicit accessible data view |
| FIN-08 / 2,4 / P1 | Configure recurring income/expenses and subscriptions in Finance; show upcoming-payment reminders in Phase 4. A reminder never posts a payment; background timing is not promised until verified |
| FIN-09 / 2 / P1 | Savings means net income minus expenses for the selected period; goal allocations do not affect ledger totals |
| FIN-10 / 2 / P1 | Hybrid expense classification uses owner-controlled merchant mappings, keyword rules and classical NLP/ML; suggestions explain their basis, require confirmation, and never write a transaction automatically |
| FIN-11 / 3 / P1 | Rolling seven-day statistical forecast is clearly separated from actuals, displays coverage/uncertainty and declines to predict when history is insufficient |
| FIN-12 / 3.5 / proposed | Intelligent statement import from XLSX/XLS/CSV/text PDF; design only in [STATEMENT_IMPORT.md](STATEMENT_IMPORT.md), pending Sol financial-integrity/reconciliation review before implementation |
| VLT-01 / 3 / P0 | Upload PDF/JPEG/PNG at no more than 10,000,000 plaintext bytes per file; the Vault cap is at most 800,000,000 accounted bytes, enforced server-side with ciphertext overhead, existing project objects and pending reservations included |
| VLT-02 / 3 / P0 | Encrypted folders, categories, tags, local title/file search, expiry date, metadata detail, secure notes, download and deletion; no OCR/full-text file search |
| VLT-03 / 3 / P0 | Security status states actual protection; passphrase/recovery and optional Android biometric gate; do not claim release readiness until platform encryption, hosted policies and recovery are validated |
| VLT-04 / 3 / P1 | Read-only PDF/image preview with external-viewer fallback; no HTML/SVG or arbitrary active-content preview |
| REM-01 / 4 / P1 | Provide budget threshold, upcoming recurring payment, savings milestone and low-balance reminders; reminders never post transactions |
| REM-02 / 4 / P1 | Provide unusual-spending insights only when reliable and explainable, plus Vault expiry/renewal reminders without exposing decrypted metadata outside the Vault |
| REM-03 / 4 / P1 | Centralize reminders in the Smart Dashboard; integrate controls into Finance, Vault, Dashboard and Settings; default notifications to generic privacy-preserving text; do not promise reliable background scheduling until verified |
| REM-04 / 4 / P1 | Use lightweight extensible internal rule evaluation, module-owned source reads and duplicate suppression; no configurable workflows or automated financial side effects |
| AUT-01 / V2 / deferred | Dedicated Automation tab, custom rule builder and configurable triggers/conditions/actions |
| AUT-02 / V2 / deferred | Complex AND/OR chains, cross-module workflows, advanced execution history and AI-powered automation |
| DSH-01 / 5 / P0 | Aggregate balance, month totals, budget use, recent activity and central reminders from module-owned reads; one consistent timezone and as-of time |
| DSH-02 / 5 / P1 | Hide balances, show up to three upcoming reminders, module health and quick actions; privacy mode hides filenames and sensitive amounts |
| DSH-03 / 5+ / P2 | Reorder/hide widgets and unified search only when basic dashboard is in daily use; no empty speculative widget framework |
| SYN-01 / 6 / P0 | Android pending expense queue survives process death; resume retries safely; errors remain visible; web clearly requires online save |
| OPS-01 / 1–6 / P0 | Security controls, tests, quota checks, encrypted backup and demonstrated restoration added before each data-bearing release |

## Finance semantics
Only INR in V1. Opening balances affect balance, not income. Future transactions are rejected; use a recurring definition instead. Negative account balances are allowed because this is a personal record, not an overdraft enforcement service. A transaction amount is positive; type determines direction. Transfers have no income/expense category. Voided records disappear from active summaries but remain inspectable.

Budgets use local calendar months in the profile's reporting timezone. Changing that timezone re-buckets historical reports; warn first and invalidate caches. Date-only document expiry remains a calendar date. A subscription is a reminder/recurrence definition, not a separate charge on top of its finance transaction. A reminder never auto-posts a charge.

## Scope control
V1 excludes FX, investments, loans/interest accounting, bank connections, UPI detection, shared accounts, arbitrary media hosting, public signups, social features and workflow scripts. Classical ML for explainable expense classification and transparent statistical forecasting are approved. SLMs, LLMs, Ollama, RAG, agentic assistants, Intelligent Digital Vault and advanced ML forecasting are deferred beyond V1.

## Failure and privacy behavior
Offline/cloud-unavailable states must not look like zero balances. Cached values show freshness; pending expenses are separate from synchronized totals. Session loss preserves unsynced operations securely. Destructive actions explain consequences. Notifications on the lock screen contain generic text by default. The dashboard never duplicates raw document storage or workflow state.

## Release sequence
Advanced Finance -> hybrid classification -> seven-day statistical forecast -> Secure Vault -> proposed Phase 3.5 Statement Import (Sol review gate) -> Phase 4 Smart Reminders & Insights -> Unified Smart Dashboard -> offline sync -> UI refinement -> security/regression hardening -> V1 release readiness -> verified free web hosting -> final Android release. Configurable Automation Engine features are V2. Detailed stage gates and measurable acceptance are in [ROADMAP.md](ROADMAP.md); the screen and API contracts define bounded implementation work.

