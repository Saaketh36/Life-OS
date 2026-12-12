# Testing and release verification
No runtime tests have been run in Phase 0 because application code does not exist. This file defines tests to implement with each feature.

## Test matrix
| Layer | Tool / environment | Essential assertions |
|---|---|---|
| Domain | Jest, pure TypeScript | Parse exact paise; no float drift; formatting, date-boundary logic and validation |
| UI | React Native Testing Library | Accessible labels, validation, error preservation, privacy masking, disabled/retry behavior |
| Database | Supabase local PostgreSQL SQL tests (pgTAP where supported) | RLS, grants, foreign-owner references, unique idempotency, shape checks and rollback |
| API | Pytest + isolated DB/storage fixtures | JWT issuer/audience/expiry, ownership, upload verification and worker authorization |
| Web E2E | Playwright on static export | Login/recovery, deep-route refresh, expense/transfer, filters, keyboard flow and responsive shell |
| Android E2E | Maestro on development/release APK | Login/session restore, keyboard/safe areas, expense, app restart and native permissions |
| Security | Adversarial integration cases + bundle inspection | Anonymous/foreign access denied, no privileged secrets, private/expired file denial |
| Reliability | Fault injection at commit/network boundaries | Lost acknowledgment and interrupted Vault upload; duplicate scheduler tick/lease reclaim apply only if V2 workflows are approved |
| Accessibility/performance | Automated web checks + TalkBack/manual release profiling | Contrast, focus, 200% text, chart alternatives, startup/list responsiveness |

## Critical finance examples
Opening A=100000 paise, B=50000. Expense 12550 from A; transfer 20000 A→B; income 10000 B. Expected A=67450, B=80000, total=147450, income=10000, expense=12550, net savings=-2550. Transfer contributes zero to income/expense. Void expense yields total=160000. Retry the original expense operation 20 times concurrently: one record, one original mutation audit, unchanged totals.

Test editing at revision 2 from two devices: one wins, one gets REVISION_CONFLICT. A transfer with a foreign destination must roll back completely. Archive race must serialize. Test "0.01", "1.10", maximum supported value, huge aggregate strings, malformed/negative/exponent values and extra decimals. Budget period tests include local midnight, month boundary, leap day and a DST timezone even though default is Asia/Kolkata.

## Authorization fixtures
Use owner A, foreign B and anonymous sessions. For every exposed table/view/RPC verify SELECT and mutation behavior. Attempt direct table insert, forged user_id, mismatched owned FK, denied audit mutation and calling internal worker functions as authenticated. Confirm function execute privileges are revoked from PUBLIC where appropriate.

## Failure injections
- Network drops after SQL commit but before response.
- Client process dies after queue save and before sync acknowledgment.
- Vault upload succeeds but finalization fails; repeated completion is safe.
- Signed upload URL replay attempts to replace ready bytes.
- Physical delete fails after metadata enters deleting.
- Two workers claim the same due work; lease expires mid-call.
- If V2 worker delivery is approved: push provider accepts request before worker crash; app dedupes known notification ID.
- Supabase is unavailable/paused and Render is asleep; core UI distinguishes unavailable from empty.
- No email delivered or link expires; owner recovery runbook works.
- Device/account switch with pending queue; no cross-owner submission.

## Backup restoration drill
1. Create synthetic accounts/transactions and dummy documents with known totals/hashes.
2. Capture schema/migration version, encrypted SQL export and object/version manifest with matching bytes.
3. Restore into an isolated local/test environment with any V2 schedules/outbound push disabled; V1 reminder evaluation remains in-app.
4. Restore required auth identities safely; map/verify user IDs and grants, not merely public table rows.
5. Verify balances, row counts, constraints/RLS, document hashes, expiry metadata and quota reconciliation.
6. Test application login/read/edit/download against restored environment; no exposure through public bucket.
7. Record date, operator, duration, recovered capture point, failures and evidence. Destroy test data safely after review.

Provider dashboard exports alone do not demonstrate restore readiness. Never test a restore by overwriting the sole live database.

## CI progression
Phase 1: typecheck, lint, unit/UI, static web export, database core-policy tests and targeted web E2E. Physical Android smoke is a recorded manual gate. Phase 2 adds full Finance SQL/concurrency coverage. Phase 3 Vault uses isolated PostgreSQL and synthetic Storage tests. Phase 3.5, if approved, adds statement-parser, money/date/reconciliation, duplicate/transfer and import rollback tests. Phase 4 reminders add deterministic rule, privacy, timezone and deduplication tests; background-delivery tests are required before any reliability claim. Phase 5 adds Dashboard aggregation states. Phase 6 adds process-death/offline and restore acceptance. V2 configurable automation would require separate worker/scheduler fault tests. Do not install every tool or run a costly APK build on every documentation edit.

## Phase 0 verification
Check required documents, local links, JSON examples, diagram fences, screen coverage, decision consistency, source dates and synthetic-wireframe labels. This validates a blueprint only; no functional, security or Android compatibility pass can be claimed.

