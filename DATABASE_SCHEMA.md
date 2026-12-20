# Database schema
The sections below preserve the original design. For the implemented tables, relationships and hosted boundary, use the [V1 implementation map](docs/architecture/V1_IMPLEMENTATION.md) and [versioned migrations](supabase/migrations). The owner reports deployment through 011. Migration 012 is a local draft.

## Conventions and ownership
Use the public schema with module prefixes for exposed tables; private/internal functions live in an unexposed private schema. Any scheduler tables would require separate V2 authorization. UUID primary keys, snake_case, UTC timestamptz, server-generated created_at/updated_at and integer revision starting at 1. Every owned row carries user_id referencing auth.users. Profiles use user_id as their primary key.

Each parent with owned children has UNIQUE(user_id,id); references use (user_id,parent_id), not parent_id alone. This prevents cross-owner relationships even if application checks are bypassed. Historical finance references use RESTRICT deletion. User-account erasure is a later explicit orchestrated operation, not cascading deletion from the UI.

All exposed owned tables enable RLS before any API grant. SELECT requires auth.uid() = user_id. User-writable fields use column grants or RPCs; never expose owner, revision or audit columns for arbitrary update. Financial tables grant authenticated SELECT only; scoped command functions perform mutations. Internal job/audit/idempotency tables have no direct client mutation grants.

## Core — Phase 1
| Table | Fields and constraints |
|---|---|
| profiles | user_id PK/FK; display_name text 1–80; reporting_timezone text validated against PostgreSQL timezone names, default Asia/Kolkata; currency text CHECK INR; privacy_mode boolean default false; timestamps; revision |
| user_preferences | user_id PK/FK; balance_hidden boolean; notifications_enabled boolean; generic_push_preview boolean default true; revision; timestamps. Device biometric preference stays device-local |

Profile provisioning is an idempotent auth-user bootstrap transaction; signup is disabled. Tests explicitly create a second identity through admin setup to test isolation.

## Finance — Phase 2
| Table | Fields and constraints |
|---|---|
| finance_accounts | id, user_id; name 1–60; kind cash/bank/wallet; currency CHECK INR; opening_balance_minor bigint; opened_on date; archived_at nullable; revision; timestamps |
| finance_categories | id, user_id; name 1–60; kind income/expense; archived_at; UNIQUE(user_id,kind,normalized_name); revision |
| finance_tags | id, user_id; name 1–40; revision; UNIQUE(user_id,normalized_name) |
| finance_transactions | id, user_id; kind income/expense/transfer; amount_minor bigint CHECK 0 < amount <= 100000000000000; account_id required; destination_account_id nullable; category_id nullable; occurred_at timestamptz; note <= 500; status posted/void; revision; timestamps |
| finance_transaction_tags | user_id, transaction_id, tag_id; composite PK; owned FKs to transaction and tag |
| finance_operations | id UUID operation key, user_id; command; canonical_request_hash; response jsonb; created_at; UNIQUE(user_id,id); no client writes; retained for lifetime of financial records |
| finance_transaction_audit | id, user_id, transaction_id; revision; operation_id; actor user/system; reason; before_data/after_data jsonb; recorded_at; immutable; UNIQUE(transaction_id,revision) |
| finance_budgets | id, user_id; period_start date CHECK first day of month; category_id nullable for overall; limit_minor bigint positive; revision; UNIQUE NULLS NOT DISTINCT(user_id,period_start,category_id) |
| finance_recurring_rules | id, user_id; kind income/expense; amount_minor; account_id; category_id; note; cadence daily/weekly/monthly; local_time; weekday/day_of_month as applicable; timezone; starts_on; ends_on nullable; enabled; revision |
| finance_subscriptions | id, user_id; name; provider_note optional; next_due_on date; expected_amount_minor; cadence monthly/yearly; remind_days_before default 3; recurring_rule_id optional UNIQUE; active; revision |

Transactions: income/expense require a category and no destination. Transfer requires distinct source/destination and no category. RPC verifies category kind, active owned accounts/categories, account opening dates and non-future occurred_at (allow only a small clock tolerance, normalize to server time if needed). CHECK constraints enforce row-local shapes; cross-table rules belong to command functions. Archive locks the same account/category row as posting so a concurrent archive cannot race a new entry.

Opening balance/date become immutable after the first posted or voided transaction; before then update through revision-aware account RPC. There is no second mutable current_balance column. Balance is opening balance + posted income − posted expense − outbound transfers + inbound transfers. SUM(bigint) may return numeric; cast exact integral totals to text at the JSON boundary. Never pass a PostgreSQL bigint JSON number to JavaScript's Number implicitly.

Transfers are one record, so both legs become visible together. Future support for true double-entry accounting would require a separate ADR, not hidden additional ledger tables.

Void requires current revision and a reason. Editing preserves transaction identity and increments revision with before/after audit in the same transaction. Deleted UI rows are voided, never physically deleted. Tag links change within the same transaction command.

## Finance write algorithm
1. Require authenticated actor; derive owner from JWT, never request user_id.
2. Claim (owner,operation_id) inside the same database transaction. Concurrent callers serialize on its unique key.
3. Existing matching command/hash returns the stored response without another write; different payload returns IDEMPOTENCY_CONFLICT.
4. Lock referenced accounts/categories in stable UUID order; lock target transaction for edit/void.
5. Check expected revision and all domain rules. Compute mutation and audit record.
6. Write response and complete operation record in the same commit. On failure all steps roll back; retries can re-attempt.
7. Invalidate client query caches only after acknowledgment. An unknown network outcome is resolved by replaying the identical operation.

Canonical hash includes command, schema version, normalized minor-unit strings, references, expected revision, occurrence timestamp and sorted tag IDs. It excludes client tracing fields. Do not retain a failing operation as successful.

## Dashboard — Phase 3
No duplicated balance, transaction or document tables. A dashboard RPC composes read models. Optional dashboard_widget_preferences(user_id,widget_key,position,enabled) is introduced only when customization ships. Cross-module activity initially unions bounded finance audit, document lifecycle and execution reads; no second event database.

## Vault

| Table | Fields and constraints |
|---|---|
| `vault_key_envelopes` | Owner, wrap and KDF fields, optimistic revision |
| `vault_folders` | Owner and UUID, owner-scoped parent, encrypted name, revision, archive timestamp |
| `vault_entries` | Owner and UUID, optional folder, document or note kind, opaque object key, bytes, encrypted metadata, wrapped data key, active or deleting state, revision |
| `vault_settings`, `vault_usage` | Owner quota and nonnegative committed and reserved byte totals |
| `vault_upload_reservations` | Owner-scoped operation ID, request hash, immutable object path, expected bytes, expiry and durable lifecycle state |
| `vault_audit` | Owner, operation event, optional entry UUID and timestamp |

A transaction lock serializes project-wide reservations. Row locks protect owner quotas and lifecycle changes. The plaintext limit is 10,000,000 bytes per file. The Storage commit guard validates the final ciphertext size before accepting metadata. See the [Vault architecture](docs/architecture/VAULT.md) and [migration 011](supabase/migrations/202611270011_vault_core.sql).

## V2 configurable Automation Engine — deferred

The following workflow tables and relationships are legacy future-design material only. They are not part of the approved V1 Smart Reminders & Insights scope and must not be implemented from this document. V1 reminder evaluation has no new table/RPC authorized yet; propose the minimum storage only after requirements, privacy, deduplication and platform behavior are reviewed. No migration is approved by this section.

| Table | Fields and constraints |
|---|---|
| automation_workflows | id, user_id; template enum; name; enabled; trigger_kind scheduled/event; validated config jsonb; timezone; next_due_at; revision; timestamps |
| automation_runs | id, user_id, workflow_id; workflow_revision; occurrence_key; scheduled_for; immutable config snapshot; state queued/running/retry_wait/succeeded/skipped/failed/cancelled; attempt_count; next_attempt_at; lease_token; lease_until; error_code; timestamps; UNIQUE(workflow_id,occurrence_key) |
| automation_events | id, user_id; kind from allowlist; resource_id; resource_revision; occurred_at; processed_at; unique event identity; no arbitrary payload executable content |
| automation_operations | id operation UUID, user_id; command; canonical_request_hash; response; created_at; UNIQUE(user_id,id); configuration/manual-request replay records, no client writes |
| notification_outbox | id, user_id, run_id; notification_id; state pending/leased/sent/retry/failed; lease_token/lease_until; attempts; next_attempt_at; provider_ticket; UNIQUE(run_id,notification_id) |
| notifications | id, user_id; run_id optional; kind; generic title/body; resource_kind/id optional; read_at; created_at; UNIQUE(run_id,kind) for run-generated notifications |
| notification_devices | id, user_id; platform CHECK android; token protected server-side; enabled; updated_at; token unique |
| automation_reports | id, user_id, run_id UNIQUE; period_start/end; timezone; aggregate payload jsonb; generated_at; no file object needed |

If V2 is separately authorized, tables containing worker tokens, event payloads or outbox secrets must live in private schema with RPC read projections. User-readable run views omit leases and provider credentials. PostgreSQL configuration validation restricts JSON fields by template and bounded values; Pydantic/client validation is supplemental. Any recurring-rule link remains Finance-owned and must not create a second automatic posting path.

## Relationships
```mermaid
erDiagram
  profiles ||--o{ finance_accounts : owns
  profiles ||--o{ finance_categories : owns
  finance_accounts ||--o{ finance_transactions : source
  finance_accounts o|--o{ finance_transactions : destination
  finance_categories o|--o{ finance_transactions : classifies
  finance_transactions ||--o{ finance_transaction_audit : records
  finance_transactions ||--o{ finance_transaction_tags : tagged
  finance_tags ||--o{ finance_transaction_tags : links
```

```mermaid
erDiagram
  profiles ||--o{ vault_documents : owns
  vault_folders o|--o{ vault_documents : contains
  profiles ||--|| vault_usage : limits
  profiles ||--o{ automation_workflows : owns
  finance_recurring_rules o|--o| automation_workflows : schedules
  automation_workflows ||--o{ automation_runs : executes
  automation_runs ||--o{ notifications : creates
  automation_runs ||--o{ notification_outbox : dispatches
  automation_runs ||--o| automation_reports : generates
```
Diagrams omit ownership edges and secondary support tables for readability; table contracts above are authoritative.

## Indexes, reporting and retention
Index owned FKs and (user_id,occurred_at DESC,id DESC) on transactions, plus destination_account_id for transfers. Add (user_id,status,expires_on) on documents and due/state indexes on work queues. Unique constraints already create indexes; do not duplicate them.

Reports use [start,end) UTC instants calculated from local calendar boundaries. Budgets sum expenses once; overall/category budget cards are alternative scopes, not additive totals. Currency is always INR. Historical category renaming updates labels, not amount semantics.

Keep financial records/audit/idempotency until explicit account erasure/export policy exists. The workflow/notification/run retention periods in this section apply only if a future V2 system is authorized; they are not V1 storage requirements. These are app retention proposals, not provider guarantees. Monitor database size monthly.

## Migration discipline
Supabase SQL migrations are sole authority. Apply schema, constraints, functions, revoke-default grants and RLS together. Integration tests assert anonymous/foreign-owner denial before release. Use forward-compatible expand/migrate/contract changes; back up before destructive schema changes. Seed only synthetic data.

