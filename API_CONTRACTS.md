# API contracts and access patterns
This document preserves the proposed API design. See the [V1 RPC map](docs/architecture/V1_IMPLEMENTATION.md) for implemented operations and draft import methods. Follow the migration SQL and client validators for actual wire formats. Finance money uses decimal integer strings in paise. Vault byte counts are bounded integers.

## Routing
| Operation | Access path |
|---|---|
| Login, refresh, logout, recovery | Supabase Auth SDK |
| Profiles/preferences and metadata reads | Supabase Data API with caller JWT and RLS |
| Financial writes and read aggregates | Supabase SQL RPC with caller JWT |
| Safe configuration writes | Revision-aware Supabase RPC |
| File upload authorization/finalization/download/delete | FastAPI /v1/vault |
| V1 reminder inputs and in-app summary | Existing module-owned finance/Vault/dashboard reads under caller JWT and RLS |
| Configurable workflow execution/dispatch | V2 only; no V1 endpoint is authorized |

Supabase requests use the project's public publishable key plus the user's bearer token. The key alone confers no ownership. Never use service-role credentials in the client. No FastAPI dependency for FIN-01 through FIN-07.

## Common behavior
Commands accept operation_id UUID; updates also accept expected_revision. Database errors use stable codes mapped by the repository into a common error type: AUTH_REQUIRED, FORBIDDEN, NOT_FOUND, VALIDATION_ERROR, IDEMPOTENCY_CONFLICT, REVISION_CONFLICT, QUOTA_EXCEEDED, TEMPORARILY_UNAVAILABLE. Do not infer friendly text from raw SQL error strings.

FastAPI responses use {data, request_id} or {error:{code,message,field_errors,retryable},request_id}; HTTP 401, 404 for missing/foreign-owned resources, 409 conflict, 422 validation, 429 throttling, 503 temporary outage. Supabase RPC has its native transport envelope; the adapter normalizes it rather than claiming it returns the FastAPI shape.

List reads default 25, maximum 100. Cursor contains last timestamp/UUID and is tied to current filters. Stable ordering requires both. Search uses bound parameters and escapes LIKE wildcards; note/title search only, no object content search.

## Finance commands
| RPC | Inputs in addition to operation_id | Result / rule |
|---|---|---|
| create_account | name, kind, opening_balance_minor, opened_on | account projection with balance string |
| update_account | account_id, expected_revision, permitted fields | Opening fields editable only before first transaction |
| archive_account | account_id, expected_revision | Existing history retained; no new postings |
| save_category / archive_category | category fields or ID, expected_revision on update | No kind changes after use; duplicate normalized name rejected |
| save_tag / delete_tag | name or ID, revision where mutable | Deleting label removes links, not transactions |
| create_transaction | kind, amount_minor, account_id, destination_account_id?, category_id?, occurred_at, note?, tag_ids[] | Posted transaction, revision and replay flag |
| update_transaction | transaction_id, expected_revision, complete editable fields | Atomic replace + audit; stale revision rejected |
| void_transaction | transaction_id, expected_revision, reason | Voided record + audit |
| save_budget / delete_budget | period_start, category_id?, limit_minor or budget_id, expected_revision on update/delete | One budget per user/month/scope |
| save_recurring_rule / archive_recurring_rule | Structured finance recurrence fields, expected_revision | Finance-owned config; Phase 4 may show reminders, never auto-post from a reminder |
| save_subscription / archive_subscription | Name, due date, expected amount, cadence, reminder lead | Finance reminder configuration only; no automatic posting or workflow link |
| get_finance_summary | period_start date, period_end exclusive date | balance/income/expense/net_savings strings; timezone; as_of |
| get_dashboard_summary | selected local month | Module aggregates, freshness and privacy-safe reminder references |

All command ownership comes from auth.uid(). Users cannot pass an arbitrary owner. “Save” creates when ID absent, updates with ID+revision; creation still requires a new operation ID. No general arbitrary field patch endpoint.

Example expense request to /rest/v1/rpc/create_transaction:
```json
{
  "operation_id": "3b26df27-f46a-4719-b3f4-efdbb7976c43",
  "kind": "expense",
  "amount_minor": "12550",
  "account_id": "8d270e2d-64e2-4445-b566-cd6854a600df",
  "category_id": "6243a35c-ae5c-44c0-9cd5-60335d76f240",
  "occurred_at": "2026-11-24T07:00:00Z",
  "note": "Lunch",
  "tag_ids": []
}
```
Result projection: {transaction_id, revision:1, status:"posted", amount_minor:"12550", replayed:false}. Same operation and payload after an unknown network result returns the same transaction ID and replayed:true. Reuse with amount "12600" is a conflict, not a new expense. Synthetic UUIDs above are examples only.

Read examples: transactions filtered by owned account/category/kind/date/status; account balances through aggregate RPC; do not derive balances from the currently loaded history page. A security-invoker view or scoped function is required for every aggregate so view-owner privileges do not bypass RLS.

## Core and configuration
update_profile(expected_revision, display_name, reporting_timezone, privacy_mode); update_preferences(expected_revision, balance_hidden, notifications_enabled, generic_push_preview). Server permits only listed fields. Archive and destructive operations require confirmation in UI, but authorization still occurs server-side.

Folder and document metadata changes use save_folder, delete_empty_folder and update_document_metadata with revision checks. Document storage state, object_key and usage counters are never client-editable. Device registration uses register_notification_device(token,platform) and revoke_notification_device(device_id), scoped to caller.

## Vault API

The client calls owner-scoped Supabase RPCs and the authenticated `lifeos-vault` Storage API. Sensitive metadata and file bytes are encrypted in the client.

| Operation | Entry points | Behavior |
|---|---|---|
| Key envelopes | `initialize_vault`, `get_vault_envelope`, `update_vault_envelope` | Store and return encrypted wraps and KDF parameters. Rotation checks the expected revision. |
| Reserve and complete | `reserve_vault_entry`, `reserve_vault_note_revision`, private bucket upload, `complete_vault_entry` | A replay with the same operation and inputs returns the same 30-minute intent. Storage verifies final size. Completion commits the entry after verifying the object. |
| Read and edit | `list_vault_entries`, `list_vault_folders`, private bucket download, `update_vault_entry` | Active objects are owner-scoped. Metadata updates require an expected revision. The client authenticates ciphertext before returning plaintext. |
| Delete and reconcile | `begin_delete_vault_entry`, private bucket remove, `finish_delete_vault_entry`, `reconcile_vault_uploads` | Quota remains charged until deletion is verified. Interrupted uploads and deletes can reconcile on retry. |
| Usage | `get_vault_usage`, `set_vault_quota` | Report committed, reserved and available bytes. The owner may lower the quota within usage constraints. |

See the [Vault architecture](docs/architecture/VAULT.md) for cryptographic and lifecycle details.

## V1 Smart Reminders & Insights
V1 reminder evaluation is lightweight and consumes module-owned facts. The Smart Dashboard is the central in-app reminder view; Finance, Vault, Dashboard and Settings may expose relevant controls. Reminder creation must be deduplicated and must not mutate a financial transaction. Notification text is generic by default. Do not promise background timing until the platform and delivery mechanism have been verified. No reminder endpoint or schema is authorized by the scope decision alone; define one only in the implementation review.

## V2 configurable automation (deferred)
The following is legacy planning material only, not an approved V1 contract: user-configured trigger-condition-action workflows, AND/OR chains, dedicated Automation UI, cross-module actions, advanced execution history, worker dispatch and AI automation. If reintroduced in V2, it requires a separate architecture/security/cost review, explicit schemas and endpoint contracts, and no arbitrary code or URL execution.

## Authentication navigation
Owner account is provisioned out-of-band using trusted admin tooling. No signup screen or signup API in the app. Supabase signup disabled at the project level. Password recovery redirects only to allowlisted HTTPS origin and the selected native scheme. Use PKCE and reject unrecognized callbacks. Do not put tokens in app logs or leave callback credentials in browser history.

## Contract verification
Before shipping each contract, test missing/expired JWT, second-owner IDs, invalid money strings, duplicate operation with same/different payload, stale revision, concurrent requests, pagination stability and time boundary cases. Publish generated FastAPI OpenAPI only when implementation exists; these planning tables are not a tested OpenAPI artifact.

