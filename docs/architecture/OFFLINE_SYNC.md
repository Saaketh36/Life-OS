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


## Implementation status · 13 December 2026

Android supports new expenses only. The explicit device save retains the original request ID and payload. A successful online load seeds an encrypted snapshot. Cached data is dated, excludes pending changes and permits only new expenses. A valid owner session remains required. Web stays online-first.

Each owner has a separate SQLCipher database and a random SecureStore key. Missing cipher support fails closed. A sign-out warning offers review or retention, and an auth transition requests snapshot cleanup. Never delete the key to repair a locked queue. No discard or automatic replacement is provided. Check confirmed history before correcting a rejected expense. An unconfirmed total can include a server commit whose response was lost.

Reconnect, foreground and one-minute active polling trigger replay. Each conditional claim has a one-minute lease. The server idempotency key protects against duplicate delivery after expiry. An acknowledged posting clears the payload and invalidates the snapshot atomically. Throttling pauses the owner queue even across manual retries and restart.

Local Node SQLite tests exercise durability and lease recovery with synthetic data. These tests cannot verify Android key custody, the compiled SQLCipher library or backup exclusion. Before real use verify the merged manifest, cold restart in airplane mode, process death, storage exhaustion, session switching, network recovery and one ledger effect per key on an approved updated APK. Use disposable accounts and synthetic amounts.

### Local integration test

Run supabase/tests/run_local_finance.ps1 with -IncludeOfflineReplay, Node 24 and a disposable PostgreSQL 16 cluster. This opt-in test uses the real file-backed SQLite queue and Finance posting function. It loses the response after the first transaction commits, closes and reopens the queue, checks that another owner cannot send the operation, replays the original ID and verifies the same receipt. The final query checks that the owner sees one posting for the exact amount and the other owner sees none. It uses a loopback test cluster with synthetic data. It does not exercise Android SQLCipher, radio changes or the HTTP transport.

### OnePlus runtime evidence · 13 December 2026

- Preview 6f702a53 on OnePlus 13R showed a cached Finance copy without an active network. One approved synthetic INR 1 expense remained pending after process termination and restart, then posted exactly once when mobile data returned. The phone kept its original network settings. This does not cover owner changes, full disk or a lost server reply on Android.
- Later source blocks scheduled delivery for the owner after an authentication rejection. A successful password sign-in for that owner requeues authentication failures. Explicit Retry sync can recheck the session. Rate limits remain in effect in either case. The claim also checks owner pauses after selecting work so competing workers respect the pause.

### 14 December · overlapping requests

Sync serializes replay for each owner. Requests arriving after selection may include a new expense, so they share a subsequent pass. Explicit retry applies only to that owner's queued pass. A storage failure is visible to its original caller without poisoning the next pass. SQLite still enforces leases, rate limits, durable auth pauses and server idempotency. Local tests cover overlapping saves, an independent owner and a throttle arriving during the first pass. Verify on a later Android build.
