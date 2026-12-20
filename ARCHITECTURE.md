# Architecture and critical review
See the [V1 implementation map](docs/architecture/V1_IMPLEMENTATION.md) for the current client, offline store and SQL contracts. The topology below also shows deferred V2 services.

## System topology
```mermaid
flowchart TD
  A["Android app"] --> C["Shared Expo client"]
  W["Laptop browser"] --> C
  C --> S["Supabase Auth and Data API"]
  C -. "V2 only" .-> F["Proposed FastAPI service"]
  C --> O["Supabase private Storage"]
  S --> P["PostgreSQL and RLS"]
  F -. "V2 only" .-> P
  O --> P
  P -. "V2 only" .-> J["Cron and durable work"]
  J -. "V2 only" .-> F
  F -. "V2 only" .-> N["Push delivery"]
```
The Cron/FastAPI/push path is deferred V2 Automation Engine architecture. V1 Smart Reminders & Insights uses lightweight internal evaluation and a central in-app Dashboard view; it does not promise reliable background delivery. Ordinary Finance and Vault do not require FastAPI. Vault clients use authenticated Supabase Storage requests; SQL reservation RPCs and restrictive Storage RLS policies enforce owner and lifecycle state. Plaintext documents and service-role credentials never pass through or into the API layer.

## Client module boundaries
```mermaid
flowchart TD
  R["Routes and app shell"] --> D["Dashboard presentation"]
  R --> M["Finance, Vault, Settings and reminder controls"]
  D --> Q["Module read APIs"]
  M --> U["Feature use cases"]
  U --> B["Pure domain rules"]
  U --> I["Repository adapters"]
  Q --> I
  I --> X["Supabase, FastAPI, local SQLite"]
```
Each feature exports only its intended read models and use cases. Dashboard composes finance summaries, Vault counts and privacy-safe reminder projections; it never mutates their tables. V1 reminder evaluation reads authoritative module data and cannot autonomously post finance operations. Vault expiry reminders must not expose decrypted filenames or contents outside the unlocked Vault. Shared UI must not import features. Infrastructure never imports screens. Features do not directly import another feature's private components or repositories.

| Module | Owns | Public boundary | Must not own |
|---|---|---|---|
| Auth/core | Identity session, profile preferences | Auth state, current user, profile read/update | Financial balances |
| Finance | Accounts, transactions, budgets, categories, recurrence definitions | Summary/history queries, finance commands and finance reminder controls | Automated transaction posting |
| Dashboard | Composition, central reminders and optional layout preferences | Dashboard view model and privacy-safe reminder references | Copies of finance or vault records |
| Vault | Encrypted metadata, object lifecycle, quota reservation, key-envelope protocol | Owner-scoped metadata, encrypted object operations, recovery and quota commands | Finance storage, custom cryptographic primitives or unwrapped-key transport |
| Smart Reminders | Lightweight internal rule evaluation, deduplication and generic notification content | Reminder projections and settings controls | Configurable workflow graphs, arbitrary side effects or guaranteed background delivery |
| Automation (V2) | Deferred configurable workflows, schedules, runs and external dispatch | To be reviewed separately if V2 is authorized | V1 dependency or hidden prerequisite |
| Shared | Tokens and reusable UI primitives | Explicit component exports | Business state or provider-specific queries |

## Authoritative rule locations
| Rule | Authority | Client role |
|---|---|---|
| Ownership / related row ownership | RLS, scoped RPC checks and composite foreign keys | Avoid showing irrelevant choices |
| Money, transfer atomicity, replay, revision checks | PostgreSQL finance RPCs | Format, validate for feedback |
| Budget month boundaries | Database reporting functions using profile timezone | Display period and query key |
| Upload reservation/state/quota | Database vault commands | Display progress |
| File type/size and upload authorization | Client preflight for UX; SQL reservation RPC, private bucket limit, ciphertext-size verification and Storage RLS | Reject unsupported local files before encryption; upload ciphertext only |
| Reminder identity and suppression | Proposed module-owned read/evaluation contracts; define storage only after review | Display next relevant reminder and state honestly |
| Background delivery | Unverified platform capability; no V1 reliability guarantee | Treat in-app Dashboard as central reminder surface |

## Critical review of the original specification
| Tension | Resolution and consequence |
|---|---|
| “Production-quality” with ₹0 and sleeping services | Aim for professional correctness; document best-effort availability. No guaranteed reminder timing or uptime |
| Financial CRUD versus atomic invariants | Read directly under RLS; protected financial writes only through SQL RPC. No dual FastAPI finance path |
| Reminder usefulness versus unverified background scheduling | V1 centers reminders in-app and reports delivery limits; configurable scheduler/worker/push architecture is deferred to V2 |
| Native secure storage versus web parity | Use platform adapters. Web sessionStorage is XSS-readable; static hosting cannot provide an HttpOnly BFF session |
| SQLite on web adds isolation requirements | Android offline queue only in V1; web online save. Revisit only with a tested browser storage design |
| Vault security depends on object privacy alone | Client encryption, envelope recovery, app lock, private bucket, server quota and Storage RLS are separate controls; release is gated on platform and hosted validation |
| Default authentication email is constrained | Owner-only bootstrap, explicit recovery delivery test and operator fallback; broad production email deferred |
| Many tables/interfaces before feature implementation | Describe future schema here, create each table and adapter only in the owning milestone |
| “Independent” modules but shared reminder dashboard | Publish narrow module-owned read models; evaluate reminders without copying protected records or adding new mutation authority |
| Editable financial history and concurrent devices | Optimistic revisions plus immutable mutation audit; void instead of hard delete |
| Recurring subscriptions and reminders overlap | Finance owns recurrence definitions; V1 reminders inform the user and never post a charge |

## Repository structure

The original implementation layout uses:
- `apps/client/app/`: Expo Router route composition; auth, main module groups, settings.
- `apps/client/src/features/<feature>/`: presentation, application, domain, data folders only as needed.
- `apps/client/src/shared/`: components, theme, reusable pure helpers.
- `apps/client/src/infrastructure/`: Supabase client, platform session adapter, API transport, later local database.
- `apps/client/src/config/`: typed public environment checks.
- `services/api/app/`: no V1 dependency; a restricted workflow-dispatch module may be considered only if V2 automation is separately authorized.
- `supabase/migrations/`: the sole authoritative SQL history; `supabase/tests/`: policy and invariant tests.
- `docs/`: detailed decisions/designs; root documents remain canonical indexes and contracts.
- `.github/workflows/`: checks and controlled deployment, created in Phase 1.
- `infra/`: only real deployment configuration.

No unused backend package or empty future feature tree in Phase 1. No Alembic history alongside Supabase migrations.

## Data flow and performance
TanStack Query keys include authenticated user, module, filters and reporting timezone. Invalidate affected account totals/history/budgets after acknowledged writes. Refetch on foreground and window focus; realtime is not required initially. Cursor-paginate history using occurrence timestamp plus UUID. Aggregate on the database, never download all transactions to calculate dashboards. Add materialized aggregates only after profiling.

Cross-device consistency is read-after-commit followed by refresh, not an offline multi-master guarantee. A new login clears the previous user's in-memory caches. V1 does not require FastAPI. Any V2 workflow transport must be reviewed separately; the Vault uses authenticated user RPCs and Storage policies, and has no client service-role credential.

## Intelligent Finance implementation checkpoint

Current Finance screens use React state, repository deadlines and owner gating. History uses an offset and deterministic ordering by the selected sort field plus transaction ID. Tags use a server-side filter across the existing relationship. CSV and goal totals consume bounded, checked pages. TanStack Query and cursor pagination in the earlier design remain future options.

The client retries an uncertain mutation with the same operation ID and frozen request. Pending requests live in screen memory until the offline stage provides durable state. Android uses SecureStore for session and classifier data. The classifier store verifies the authenticated route owner before using that owner's storage key. See [AUDIT_REPORT.md](AUDIT_REPORT.md).

