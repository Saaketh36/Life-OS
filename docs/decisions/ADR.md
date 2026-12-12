# Architecture decision records
Status key: Baseline = selected design awaiting Phase 0 review; Deferred = must resolve before affected phase. These records capture trade-offs, not implementation claims.

## ADR-001 — One Expo codebase (Baseline)
Decision: React Native/Expo/TypeScript/Router for Android and web, static web output.
Reason: solo maintenance and shared behavior.
Alternatives: separate native Android and React web; a web wrapper.
Trade-off: platform adapters and native compatibility testing remain necessary.
Revisit: a proven platform requirement cannot be met with supported Expo/native modules.

## ADR-002 — Managed data plus focused FastAPI (Baseline)
Decision: Supabase Auth, RLS and SQL RPCs handle core finance and the Secure Digital Vault. FastAPI is not required for V1 reminders, Vault upload, download or key handling. A restricted workflow-dispatch service may be reconsidered only if configurable V2 automation is separately approved.
Alternatives: route everything through FastAPI; no custom backend.
Trade-off: Supabase Storage ownership, RPC permissions and quotas must remain aligned; sleeping Render does not block finance or the Vault.
Revisit: an evidenced Vault requirement cannot be met with the existing controlled Supabase RPC/Storage path; do not add a service solely to proxy encrypted bytes.

## ADR-003 — Exact money and single-row transfers (Baseline)
Decision: INR-only, bigint paise, string wire format, authoritative SQL mutation and derived balances.
Alternatives: floating-point values, mutable balance columns, full double-entry ledger.
Trade-off: FX and accounting-ledger features are excluded; query aggregation must be indexed.
Revisit: multiple currencies or formal accounting becomes a real requirement.

## ADR-004 — Replay and revision guarantees (Baseline)
Decision: operation identity + canonical request hash + stored response in the same transaction; optimistic revision and immutable audit for edits.
Alternatives: client button disabling only; last-write-wins.
Trade-off: support tables/storage, explicit conflicts.
Revisit: retention/volume demands compaction without losing dedupe guarantees.

## ADR-005 — Single SQL migration authority (Baseline)
Decision: Supabase versioned SQL for schema, functions and RLS.
Alternatives: Alembic plus SQL migrations; dashboard-only changes.
Trade-off: explicit SQL review needed.
Revisit: only if Supabase is replaced; never maintain two authoritative histories.

## ADR-006 — Platform sessions and restricted signup (Baseline)
Decision: owner-only email/password, Android SecureStore, web sessionStorage, tested limited recovery.
Alternatives: persistent browser localStorage; BFF HttpOnly sessions; public signup.
Trade-off: browser login does not persist indefinitely and remains XSS-readable; recovery email restrictions matter.
Revisit: stronger web threat model or more users requires a reviewed auth/delivery architecture.

## ADR-007 — Android selective offline queue (Baseline)
Decision: new expenses only, durable native outbox in Phase 6, server idempotency; online-only web.
Alternatives: universal offline multi-master sync or SQLite/WASM in browser.
Trade-off: platform feature asymmetry and no offline transfers/edits.
Revisit: measured user demand plus tested browser storage durability/security.

## ADR-008 — V2 workflow scheduler proposal (deferred)
Status: Not an approved V1 architecture decision. V1 Smart Reminders & Insights has no Cron/FastAPI worker dependency and makes no reliable background scheduling promise. If configurable V2 workflows are separately authorized, evaluate Supabase Cron for durable occurrence records and a bounded worker for external effects.
Alternatives to evaluate only in that V2 review: Render in-process cron; separate paid worker/queue; additional Edge runtime.
Trade-off: free-tier delays, wake secret management and at-least-once push would require new cost, security and reliability review.
Revisit: measured reliability cannot meet accepted personal-use needs; seek architecture/cost approval first.

## ADR-009 - Supabase private Storage and client-side encryption (Selected for Vault V1)
Decision: use the existing Free Supabase project, private `lifeos-vault` bucket, authenticated Storage access and controlled SQL reservation/lifecycle RPCs. Encrypt documents and sensitive metadata on-device with the approved AES-256-GCM envelope protocol. Application project ceiling is 800,000,000 accounted bytes, with 10,000,000-byte plaintext files and 200,000,000 bytes of provider headroom. No external object provider or separate API is required.
Alternatives: B2, R2, or a FastAPI proxy. These would add another provider, credentials or compute path without a demonstrated need.
Trade-off: storage and database usage share project limits; global quota accounting, existing-object checks and provider dashboard egress/storage checks are mandatory. Storage RLS must remain safe alongside unrelated policies.
Release gate: local cryptography, quota, RLS, backups and tests; then platform exports/interoperability and physical Android validation; owner-approved backup, migration 011 deployment and hosted postchecks before real uploads. Recheck Free-plan usage and do not enable paid services.

## ADR-010 — No speculative infrastructure (Baseline)
Decision: feature folders receive real implementations without speculative global state or services. V1 permits local hybrid classical ML for user-confirmed expense classification and transparent statistical forecasting. SLMs, LLMs, Ollama, RAG, agentic AI and advanced ML forecasting remain excluded from V1.
Alternatives: scaffold entire stack now.
Trade-off: incremental setup work in later phases.
Revisit: dependency proposal must show current requirement, alternative, cost, maintenance and tests.

## ADR-011 — Reference-inspired accessible design (Baseline)
Decision: near-black/violet tokens, shared Manrope hierarchy, one prominent balance card, compact details, mobile bottom actions and desktop sidebar.
Alternatives: literal image clone, generic admin template.
Trade-off: reference's tiny text and decorative density deliberately adjusted for accessibility.
Revisit: actual user/device testing, not aesthetic inconsistency per module.

## ADR-012 - Finance request recovery and classifier storage (Implemented locally)

Retain the original operation ID and payload when a finance write has an uncertain result. Treat confirmed rejection as editable. Keep the request in screen memory for the current milestone and use the later offline outbox for restart durability.

Select classifier backing storage by platform. Use SecureStore on Android and tab-scoped session storage on web. Resolve each storage key from the authenticated route owner, and reject an action if the session has changed. Keep training data local and user-labeled. See [AUDIT_REPORT.md](../../AUDIT_REPORT.md).

