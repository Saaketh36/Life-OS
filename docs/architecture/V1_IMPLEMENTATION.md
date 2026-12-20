# LifeOS V1 implementation map

Working tree reviewed on 14 December 2026. [Live progress](../../LIVE_PROGRESS.md) distinguishes the latest local code from the installed phone build. The owner reports hosted migrations 001–011. The [statement import migration](../../supabase/migrations/202612020012_finance_statement_import.sql) remains a local draft.

## Runtime boundaries

```mermaid
flowchart LR
  A[Android preview] --> R[Expo Router]
  W[Browser] --> R
  R --> B[Authenticated owner boundary]
  B --> H[Home]
  B --> F[Finance]
  B --> V[Vault]
  H --> D[Supabase Data API]
  F --> D
  F --> Q[Android SQLCipher expense queue]
  Q -->|Same owner and operation ID| D
  V -->|Wrapped keys and encrypted metadata| D
  V -->|Encrypted payloads| S[Private Storage]
  D --> P[(PostgreSQL)]
  S -->|Reservation and owner policies| P
  F -->|Local review| I[Statement parser]
  I -. Confirm after 012 .-> D
```

- [Authentication](../../apps/client/src/features/auth) scopes the mounted client to the signed-in user. Session credentials stay out of test reports. Dashboard data and settings load through [owner-scoped reads](../../apps/client/src/features/dashboard/dashboardRepository.ts).
- [Finance](../../apps/client/src/features/finance) keeps amounts as integer paise and uses the profile calendar for date ranges. The source of truth is a confirmed server transaction. [Offline expenses](OFFLINE_SYNC.md) retain an operation ID for replay and separate failed, waiting and unconfirmed states.
- [The summary screen](../../apps/client/app/%28main%29/home.tsx) projects Finance reminders on-device. An explicit Vault storage check reads aggregate usage only. Titles, dates and document details stay inside the unlocked Vault. See [reminder boundaries](AUTOMATION.md).
- [The import workflow](../../STATEMENT_IMPORT.md) separates local parsing from a reviewed server operation. The file picker does not by itself authorize posting. A rollback has its own operation ID. Keep the raw statement private.

## Selected entity relationships

The diagram focuses on owner and lifecycle relationships. Audit tables and most columns are omitted. Inspect the linked SQL for actual composite keys, grants, constraints, policies and transaction boundaries.

```mermaid
erDiagram
  AUTH_USERS ||--o| profiles : owns
  AUTH_USERS ||--o| user_preferences : configures
  AUTH_USERS ||--o{ finance_accounts : owns
  AUTH_USERS ||--o{ finance_categories : owns
  finance_accounts ||--o{ finance_transactions : source
  finance_accounts o|--o{ finance_transactions : destination
  finance_categories o|--o{ finance_transactions : classifies
  finance_categories o|--o{ finance_budgets : scopes
  finance_transactions ||--o{ finance_transaction_tags : has
  finance_tags ||--o{ finance_transaction_tags : labels
  finance_goals ||--o{ finance_goal_contributions : receives
  finance_recurring ||--o{ finance_recurring_executions : records
  AUTH_USERS ||--o{ finance_operations : deduplicates
  AUTH_USERS ||--o| vault_key_envelopes : owns
  AUTH_USERS ||--o| vault_usage : accounts
  AUTH_USERS ||--o| vault_settings : sets
  AUTH_USERS ||--o{ vault_upload_reservations : reserves
  AUTH_USERS ||--o{ vault_entries : owns
  vault_folders o|--o{ vault_entries : contains
  finance_import_batches ||--|{ finance_import_sources : draft
  finance_import_sources ||--o{ finance_import_rows : draft
  finance_transactions o|--o{ finance_import_rows : draft
```

## Vault data flow

1. The [key protocol](../../apps/client/src/features/vault/domain/vaultCryptoProtocol.ts) creates a random master key. PBKDF2-HMAC-SHA-256 derives the passphrase wrapping key with 600,000 iterations and a fresh 16-byte salt. A separate recovery secret provides another wrap of the same master key.
2. Each payload gets a random data key. AES-256-GCM authenticates payload, metadata and wrapped entry key with distinct context strings incorporating protocol version, owner, entry and purpose. Combined data contains the nonce, ciphertext and tag.
3. [The service](../../apps/client/src/features/vault/data/vaultService.ts) prepares an encrypted object, reserves quota, uploads ciphertext and requests completion. If the response is lost it checks completion before exposing retry. The server verifies ownership and stored size. Content signatures and plaintext checks happen on the client.
4. Deleting an entry requires a server transition, removal of the reserved object and a completion check. An interrupted test requires reconciliation and a read-only inventory. Never delete Storage rows by hand.
5. Locking clears active key references and decrypted views. Browser downloads and external viewers can retain plaintext. See [security limitations](VAULT_SECURITY_REPORT.md) and the [test and cleanup guide](VAULT_RUNTIME_TEST_GUIDE.md).

## SQL call index

The index lists public-schema function definitions by their latest source migration. A definition does not imply a client grant. Storage policy helpers, trigger functions and inventory functions are server-side controls. Never invoke them as substitutes for supported app flows. Direct table reads also require an authenticated owner and matching RLS policies.

| Migration | Latest definitions in the working tree |
| --- | --- |
| [001 core](../../supabase/migrations/202611240001_core.sql) | `update_profile`, `update_preferences` |
| [002 finance](../../supabase/migrations/202611240002_finance.sql) | `create_finance_account`, `create_finance_category`, `get_finance_summary`, `save_finance_budget` |
| [003 dashboard](../../supabase/migrations/202611240003_dashboard.sql) | `get_dashboard_summary` |
| [004 finance accounts](../../supabase/migrations/202611260004_finance_accounts.sql) | `get_finance_account_balances` |
| [005 finance categories](../../supabase/migrations/202611260005_finance_categories.sql) | `update_finance_category` |
| [006 finance analytics](../../supabase/migrations/202611260006_finance_analytics.sql) | `get_finance_analytics` |
| [007 finance tags](../../supabase/migrations/202611260007_finance_tags.sql) | `create_finance_tag` |
| [009 finance goals](../../supabase/migrations/202611260009_finance_goals.sql) | `save_finance_goal`, `contribute_finance_goal` |
| [010 finance recurring anchor and replay](../../supabase/migrations/202611270010_finance_recurring_anchor_and_replay.sql) | `save_finance_recurring` |
| [011 vault core](../../supabase/migrations/202611270011_vault_core.sql) | `vault_storage_can_upload`, `vault_storage_can_read`, `vault_storage_can_delete`, `vault_project_storage_inventory`, `vault_check_storage_commit`, `initialize_vault`, `get_vault_envelope`, `update_vault_envelope`, `get_vault_usage`, `set_vault_quota`, `create_vault_folder`, `update_vault_folder`, `list_vault_folders`, `reserve_vault_entry`, `reserve_vault_note_revision`, `complete_vault_entry`, `list_vault_entries`, `update_vault_entry`, `begin_delete_vault_entry`, `finish_delete_vault_entry`, `cancel_vault_upload`, `finish_cancel_vault_upload`, `reconcile_vault_uploads`, `get_vault_audit` |
| [012 finance statement import](../../supabase/migrations/202612020012_finance_statement_import.sql) | `create_finance_transaction`, `update_finance_transaction`, `void_finance_transaction`, `update_finance_account`, `set_finance_transaction_tags`, `execute_finance_recurring`, `get_finance_import_context`, `confirm_finance_import`, `list_finance_import_batches`, `get_finance_import_batch`, `rollback_finance_import` |
