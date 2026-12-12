# Security and threat model
Planning baseline. Controls below are requirements, not completed security certifications.

## Assets and trust boundaries
Protect owner identity/session, financial history, document contents and metadata, storage/database credentials, signing keys, backup archives and notification tokens. Treat browser and Android inputs as untrusted. V1 boundaries are device↔Supabase, CI↔deployment and backup↔restore; device↔FastAPI, worker↔storage and scheduler↔worker apply only if a separately approved V2 workflow service is introduced.

Threat actors include anonymous callers, an authenticated foreign user, stolen-device users, malicious content/dependencies, leaked URLs/tokens, and mistakes by the owner or operator. A compromised unlocked device/browser or cloud administrator is outside the protections of ordinary RLS/private buckets; encryption design must state its separate threat model.

## Threat matrix
| Threat | Required control | Verification / residual risk |
|---|---|---|
| Cross-owner reads/writes | RLS, composite FKs, scoped functions | Two identities try every read/write; UUID secrecy is not security |
| Definer-function escalation | Revoke public execute; fixed empty search_path, fully qualified names; dedicated limited owner; derive auth.uid; explicit ownership | Inspect grants and invoke functions without/with foreign JWT |
| Financial replay or races | Unique operation key + payload hash, one SQL transaction, revision lock | Concurrent identical saves, timeout-after-commit, concurrent edit |
| XSS/token theft on web | No raw HTML; strict CSP; local fonts; no analytics scripts; sessionStorage | Dependency review and CSP tests; any script executing on origin can still read token |
| Stolen Android phone | SecureStore, OS lock, optional biometric app gate; blank sensitive app-switcher view | Test lock/background behavior; rooted/unlocked compromised devices remain a risk |
| Leaked public storage URL | Private buckets, narrow signed capability, short TTL, opaque keys | Anonymous/expired/foreign download tests; already issued URL lives until expiry |
| Malicious/oversized upload | MIME allowlist, magic-byte validation, size/quota reservations, immutable version/checksum verification | Mismatch, replay and simultaneous upload tests; no malware-free claim |
| Provider credential leakage | Server-only secrets, narrow bucket/prefix scope, rotation | Inspect client bundles/logs; no service role in client configuration |
| Worker impersonation | Dedicated rotated shared secret, constant-time comparison, rate limits | Reject user JWT/wrong secret/replayed job completion token |
| Notification disclosure | Generic previews, minimal payload, authorized deep links | Locked-screen inspection and foreign resource navigation test |
| Data loss/corruption | Encrypted independent backups, checksums and actual restore drills | Restore clean environment and compare totals/object hashes |
| Supply-chain compromise | Lockfiles, minimal dependencies, review updates, least-privilege CI | Audit findings evaluated; no blind upgrades |
| Cost exhaustion | Authenticated bounded APIs, provider caps, quotas, no arbitrary jobs | Burst uploads/requests, provider dashboard checks; app limits are not universal billing caps |

## Identity and session design
Email/password owner-only bootstrap. Disable public signup before publishing. Prefer the owner's existing organization-member email for the limited personal alpha recovery path; do not solicit or store credentials in documentation.

Android persists sessions using an explicit SecureStore adapter, handles oversized/write failures and tests refresh after process death. No fallback to AsyncStorage/plaintext. Biometric gating belongs to app access, not every refresh-token read; it must not break background/foreground session renewal.

Web uses sessionStorage scoped to the tab. It survives reloads but not a closed session; user-visible explanation belongs in login. This is an intentional persistence trade-off, not an HttpOnly-cookie claim. A static SPA cannot manufacture server-only cookies for direct Supabase requests. If stronger web session isolation becomes necessary, review a BFF as an architectural change.

Recovery uses allowlisted redirects and PKCE. Test expired/used link, wrong origin, revoked session and generic error messages. Default Supabase email is restricted and best effort; broader use requires a separately approved delivery solution. Operator recovery through the Supabase dashboard is documented as an emergency personal-use fallback, not an automatic app feature. [S6](docs/requirements/SOURCES.md)

## FastAPI authorization
Validate JWT signature through trusted Supabase JWKS, allowlisted algorithm, expected issuer/audience, expiry and subject. Cache JWKS with bounded lifetime and refresh on unknown key; fail closed if verification cannot complete. Do not trust decoded unverified claims or user_id from request bodies. For sensitive file authorization, also check active user/session status through Supabase Auth where feasible; local signature verification alone cannot promise immediate revocation.

Use caller-scoped Supabase reads/RPCs for ownership. Isolate privileged internal worker/vault commands from user endpoints. CORS allows only deployed origin and explicit development origins, never wildcard credentials. TLS everywhere. Rate-limit authorization and upload-intent endpoints; enforce persistent quotas in the database, not only per-process counters.

## RLS/function policy
Use security invoker for ordinary reads; use tightly scoped definer commands only where denied table DML requires it. Tables in exposed schemas have RLS and minimal grants. Authenticated users cannot directly insert finance_operations, audit rows, worker state or quota counters. Any future V2 scheduler role must receive only explicitly reviewed internal functions; V1 reminders add no scheduler role. All functions reject absent auth for user entry points. Views use security-invoker behavior or equivalent explicit scoping.

RLS is not sufficient if a backend uses service role indiscriminately. Trusted worker functions must still operate on a claimed run's owner and authorized template; never accept an unconstrained owner/resource combination. [S7, S8, S9](docs/requirements/SOURCES.md)

## Device data and sign-out
No tokens/private records in telemetry, crash breadcrumbs or screenshots used as fixtures. Query cache is in memory initially. Android outbox excludes unnecessary personal notes where possible, resides in app-private storage and is excluded from OS backups; SQLite is not encrypted by default. Assess device encryption separately in Phase 6.

Sign-out immediately ends network access and clears session/cache. If unsynced entries remain, show “sync, keep locked on this device, or explicitly discard”; never silently delete. Queued rows remain bound to their original owner and cannot upload under a new account. Uninstall can destroy local-only data; show this warning when unsynced entries exist.

## Vault and backup release gate
Use synthetic files until the hosted private bucket, quota and cleanup checks, and cross-platform recovery drill pass. Vault clients encrypt content and sensitive metadata before authenticated access to the private Storage bucket. Biometric unlock protects the cached master key on Android. See the [Vault audit](docs/architecture/VAULT_SECURITY_REPORT.md).

The pre-deployment PostgreSQL archive protects the application schemas. Keep it outside the repository in a restricted directory on owner-controlled encrypted storage. The separate Vault backup contains the encrypted object files, authenticated manifest and proof. Keep the backup unlock credential in a separate secure location. Verify restoration before using the Vault for sensitive records. See the [release runbook](docs/architecture/VAULT_RELEASE.md).

