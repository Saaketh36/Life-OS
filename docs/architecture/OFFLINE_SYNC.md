# Selective offline recording
Phase 6, Android only. Phase 1–5 require connectivity to save. Web remains online-first with explicit retry; no claim of durable browser offline expenses.

## Queue record and lifecycle
SQLite outbox fields: operation_id UUID PK, owner_id, schema_version, canonical_payload, payload_hash, state, created_at, attempt_count, next_attempt_at, last_error_code, server_transaction_id nullable. Save the row in a SQLite transaction before displaying “Saved on this device.” A write failure must leave the form intact, not announce success.

```mermaid
stateDiagram-v2
  [*] --> pending
  pending --> sending: foreground sync
  sending --> synced: acknowledged or replayed
  sending --> pending: network or temporary failure
  sending --> needs_attention: permanent validation error
  pending --> blocked_auth: session expired
  blocked_auth --> pending: same owner signs in
  needs_attention --> pending: corrected new operation
  synced --> [*]: safe local compaction
```

Only new expenses are queueable initially. Transfers, edits, voids and account creation require online execution. Cached account/category lists contain stable IDs, revision and fetched time; display freshness. “Pending” amounts do not silently alter authoritative total balance. A separate pending subtotal may show projected spending.

## Synchronization algorithm
On foreground, connectivity recovery or explicit Retry: restore session, check owner, acquire a single local worker lock, reset expired sending leases, then process a small ordered batch. POST the same canonical payload and operation ID on every retry. A crash after server commit but before local acknowledgment is resolved by server replay. Mark synchronized locally only after recording the server ID in a transaction; then invalidate query caches.

Retry network/5xx/429 with exponential backoff and jitter, respecting Retry-After; cap delay at 15 minutes. 401 refresh once then block for login. Ownership/category/archive/revision errors require attention, not endless retry. Do not discard an entry after N failures. Do not delete dedupe keys on a timer that is shorter than possible offline retention.

Changing a rejected entry creates a new operation only after the old operation is definitively rejected/uncommitted. For an unknown result, replay first; editing its payload under the same UUID must fail. If committed, correction is an online edit of that server record with expected revision.

## Ownership and loss boundaries
Separate queues by owner. Logging into another account never uploads previous entries. Sign-out offers sync/keep locked/explicit discard. App uninstall/device loss can destroy pending records; warn when any remain. OS background work is opportunistic; reliable synchronization occurs when LifeOS resumes. SQLite is durable, not inherently encrypted. Exclude the outbox from automatic device backup and assess local encryption before sensitive data use.

## Acceptance scenarios
Airplane mode save → process kill → restart → same item pending. Two workers/three retries → one server expense. Commit then lost response → one expense. Archived account after offline save → visible repair, no wrong-account substitution. Different owner login → no upload. Full disk → form preserved and no fake success. Server outage → readable pending/error state with no lost rows.

