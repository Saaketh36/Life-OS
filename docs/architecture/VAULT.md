# LifeOS Digital Vault

## Status and release gate

The independent local security review found and corrected defects in key lifetime, biometric revocation, Storage finalization and backup integrity. The owner reports migration `202611270011_vault_core.sql` deployed to production on 2 December 2026; the owner-run read-only postcheck passed. A separate read-only CLI history check confirms migrations 001–011 match the intended project, with no pending migration. The postcheck reported project Storage at 0 bytes, 0 objects and 0 unverifiable sizes. Use synthetic documents until hosted functional and runtime gates pass. See the [security report](VAULT_SECURITY_REPORT.md) for findings and the [release runbook](VAULT_RELEASE.md) for owner actions.

The owner reports the Supabase project remains Free and showed database 0.028/0.5 GB, Storage 0/1 GB, egress 0.001/5 GB, cached egress 0/5 GB, MAU 2/50,000, Functions 0/500,000, and Realtime 0/200 connections and 0/2,000,000 messages. These are owner-confirmed dashboard values, not live agent-side measurements. No plan upgrade or paid service is permitted.

## DV-01 through DV-14 implementation checkpoint

| Stage | Local status | Remaining evidence or gate |
|---|---|---|
| DV-01 Security architecture and protocol | Local independent review completed and findings addressed | Validate production and signed-app assumptions |
| DV-02 Schema, private Storage and RLS | Migration 011 deployed; owner postcheck passed; remote history 001–011 matches | Synthetic hosted Storage API smoke test and cleanup |
| DV-03 Cryptography and key management | AES-GCM, KDF, recovery and wiped-key regressions pass | Android native and Android/browser runtime interoperability |
| DV-04 Setup, unlock, recovery and locking | Stale results are discarded; setup now reports safe stages and reconciles an exact committed envelope after a lost RPC response | Build 8 hung on physical setup for over three minutes per owner report; diagnostic build and OnePlus stage timings still required, along with lock/recovery checks |
| DV-05 Android biometrics | SecureStore binds the device key to the current protected envelope | Real device enrollment, prompt, removal and invalidation |
| DV-06 Encrypted upload | Local ciphertext flow and reservation handling exercised | Hosted upload, retrieval, retry and cleanup with synthetic data |
| DV-07 Retrieval, preview and export | Local action gating, app cache cleanup and browser Blob lifecycle implemented | Device and browser preview, cleartext export and destination behavior |
| DV-08 Folders, search, favourites and notes | Encrypted favourites, revision-safe note editing, and unlocked audit history implemented | Synthetic interactive verification |
| DV-09 Quota and lifecycle | Owner and project limits, immutable uploads and confirmed deletion reviewed | Free-tier usage and metered egress review |
| DV-10 Backup and recovery | Authenticated inventory, server-enforced capacity bounds and tombstone-safe restore | Runtime restore drill |
| DV-11 Expiry and LifeOS integration | Encrypted dates and 30-day/overdue reminders stay inside the unlocked Vault | Local expiry tracking exists; Phase 4 permits privacy-preserving reminders, but dashboard/notification integration has not begun and no background delivery is promised |
| DV-12 Android and web interfaces | Route and platform-specific file choices implemented | Signed-device and browser interactions |
| DV-13 Security and regression testing | Findings and targeted checks documented | End-to-end hosted and device evidence |
| DV-14 Production release preparation | Backup, migration 011 deployment, postcheck and APK build preparation verified | Hosted synthetic tests, approved internal APK build and recorded runtime evidence |

## Threat model

The Vault protects document bytes and sensitive metadata from database and object-storage readers, including a database-only compromise. The client encrypts bytes and metadata before transmission. Supabase sees the authenticated owner ID, record and folder IDs, broad record kind, encrypted fields, timestamps and byte lengths. TLS protects transport; private bucket policies and owner-scoped RPCs protect access. Neither replaces client-side encryption.

This design does not protect data from malware or a fully compromised/unlocked device, a malicious app with access to an exported file, an owner who loses both unlock methods, OS screenshots or backups, or availability loss at the provider. JavaScript strings and native APIs cannot promise perfect memory zeroization. The UI clears byte buffers, key buffers, decrypted metadata, in-memory entries, open-note content, and passphrase/recovery/note/search/edit drafts on lock; Android cache copies are removed when the user returns from a preview or locks the app. JavaScript engines may retain prior string allocations until garbage collection. External viewers and user-selected exports may retain plaintext copies.

## Cryptographic protocol v1

- Generate a random 256-bit Vault master key (VMK), a fresh 16-byte PBKDF2 salt, and an independent 256-bit recovery key using the platform cryptographic random source.
- Derive a 256-bit passphrase wrapping key with PBKDF2-HMAC-SHA-256 at 600,000 iterations. Passphrases are NFC-normalized and limited to 12–256 UTF-8 bytes.
- Wrap the VMK twice with AES-256-GCM: once under the passphrase-derived key and once under the recovery key. AES-GCM uses a 12-byte random nonce and a 16-byte authentication tag; the stored combined form has 28 bytes of overhead.
- Each file or note receives an independent random 256-bit data-encryption key. AES-256-GCM encrypts content under that key; the VMK wraps the data key. Encrypted metadata and folder names use the VMK.
- Associated data binds each cryptographic value to protocol version, owner UUID, object UUID and purpose. Swapping ciphertext across users, records or fields fails authentication.
- The recovery key is 64 hexadecimal characters. It is displayed once and never sent to Supabase. The client must not invent a fallback key or silently weaken KDF parameters.
- Rotation preserves the VMK and rewraps it under a new passphrase and recovery key using optimistic revisions. The owner acknowledges the new recovery key before the envelope changes. Older backups retain their original unlock credentials.
- Optional Android biometric unlock stores the VMK and its envelope binding in Expo SecureStore with `requireAuthentication`. The cache is native-only, per owner and opt-in. A changed envelope requires biometric re-enrollment.

The crypto adapter uses Expo Crypto for CSPRNG and AES-GCM and `@noble/hashes` 2.4.0 for PBKDF2 and SHA-256. The owner completed the targeted registry-verified lock repair and reports npm registry signature verification passed. The installed package, manifest pin, lock version, official tarball URL and owner-verified SHA-512 agree. The SHA-256 and PBKDF2 published vectors pass using the installed Noble implementation. Expo's installed Android source was reviewed: it uses `SecureRandom`, AES/GCM and `GCMParameterSpec`, applies AAD, and serializes `IV || ciphertext || tag`. Expo's web source uses WebCrypto AES-GCM with the same IV/tag/AAD and combined-data convention. The platform source review and successful exports do not execute either platform adapter; Android native and browser runtime interoperability still require device/browser testing.

## Data and storage policy

- Use the existing Supabase project and a private bucket named `lifeos-vault`, allowing only `application/octet-stream` and a 10,000,028-byte ciphertext maximum.
- Maximum plaintext file size: 10,000,000 bytes. Initial allowed document signatures are PDF, JPEG and PNG. Secure notes are UTF-8 text. Client preflight checks extension, MIME and a bounded byte signature; storage accepts only encrypted bytes.
- Default per-owner Vault quota: 800,000,000 bytes, with server-side downward adjustment. This leaves 200,000,000 bytes below the project storage ceiling.
- Per-owner accounting includes ciphertext, encrypted metadata, wrapped data keys and active reservations. A transaction advisory lock serializes cross-user project-wide reservations. The Vault allows 1,000 active or newly reserved entries and 500 folders including archived folders. An encrypted note revision uses the existing note's logical slot.
- Before each reservation, the server sums existing object sizes across the Supabase project plus all pending Vault reservations and fails closed if size metadata is missing or the 800,000,000-byte safety ceiling would be exceeded. This preserves headroom for unrelated project storage.
- The server verifies actual stored ciphertext size before changing a reservation to committed. A timeout can be retried with the same operation. Expired uploads and deletes use an explicit cleanup lifecycle; quota is released only after object absence is verified.
- Storage paths contain owner and record UUIDs, never filenames or titles. The database stores file names, titles, categories, tags, expiry dates, note contents, and folder names only inside authenticated ciphertext. Plaintext search is local while unlocked.
- RLS permits owner reads and revokes direct client writes. Owner-checked `SECURITY DEFINER` RPCs use an empty `search_path` and grant execution to `authenticated` only. A Storage authorization probe requires a live owner reservation. The deferred metadata guard checks the final ciphertext size and locks the reservation. Restrictive policies constrain owner reads and deletions and deny direct object updates for the Vault bucket.
- Supabase project egress is provider-metered and is not exposed through this app schema. Check egress in the Supabase dashboard during deployment and ongoing operations. Server-side storage reservations guard upload bytes; they cannot guarantee an egress cap.

## Application flows

The current local route supports setup, passphrase/recovery unlock, optional biometric unlock, folder navigation, rename/archive, encrypted note creation/viewing/body editing and document management, local search across title/file/category/tags, metadata edits with revisions, expiry tracking within the unlocked Vault, deletion confirmation, quota display/lowering, lock on background/visibility and five minutes of inactivity, explicit previews, exports, and encrypted backup/restore. Note edits create a new ciphertext object and key, use a revision-checked server reservation, atomically switch active records only after object verification, and clean up the previous ciphertext through the resumable deletion lifecycle. Expiry dates are not surfaced in OS notifications or the Dashboard. The approved Phase 4 scope now permits privacy-preserving reminders, but implementation remains pending a separate privacy and platform-delivery review; no decrypted filename or document content may leave the unlocked Vault.

Android preview uses a dedicated app-cache directory and the installed system viewer. The Vault sweeps the directory on return, lock, or the next Vault visit. Web preview uses a temporary Blob URL and a separate tab, with cleanup when the Vault regains visibility. Explicit export creates a plaintext copy at the selected destination. System viewers and export destinations can retain their copies.

Encrypted backups contain one ciphertext file per record UUID, a manifest, and a separate AES-GCM proof that authenticates the exact owner-bound manifest. The manifest holds encrypted database fields, the key envelope, sizes and SHA-256 checksums. Restore verifies the backup credential, full inventory, ciphertext checksums, authenticated metadata and document signatures before importing. Matching items are reused and conflicting records are preserved. A deleted item is restored under a new authenticated identity without altering its tombstone. Artifacts are processed individually. Desktop browser backup export requires folder write access. The bounds are 1,000 entries, 500 folders and a 20 MB manifest. See the [release runbook](VAULT_RELEASE.md).

## Local verification coverage

- Client tests cover key creation/unlock/recovery, wrong-owner and tamper rejection, AES-GCM context binding, key rotation, biometric-store protections, strict PostgREST parsing, preflight signatures, encrypted upload and replay behavior, backup confidentiality/checksums/idempotent restore, and UTF-8/base64 handling.
- The isolated PostgreSQL runner applies migrations 001–011, runs the existing Finance/migration-010 suite, checks Vault RLS and permissions, owner isolation, quota accounting, upload/deletion lifecycle and a two-session concurrent reservation test.
- Local verification does not prove Expo native AES behavior, browser behavior, actual Supabase Storage policy compatibility, hosted project storage usage, Android biometric behavior or physical-device stability.
- Final local run on 2 December 2026 passed TypeScript and 134/134 client tests with no skips. The isolated PostgreSQL runner exited 0 and returned `Core baseline schema verifier: PASS|251|0|none`. It verified the 011 preflight and postflight, Finance preservation, owner isolation, correct Storage probe and commit behavior, quota concurrency, inventory limits and revision-checked note replacement. The owner-run Stage A preflight subtotal matched the dashboard's 0 GB Storage report; the later production postcheck again reported zero Storage bytes, objects and unverifiable sizes.
- The real Noble SHA-256 and PBKDF2-HMAC-SHA-256 vector test passed against installed `@noble/hashes@2.4.0`. `package.json` remains unchanged; `package-lock.json` now records the official tarball URL and SHA-512 verified by the owner, with the empty root package key preserved. The owner reports npm signature verification succeeded. The exact targeted repair and its PS 5.1 fixtures are recorded in [PROGRESS.md](../../PROGRESS.md).
- Android Hermes export passed with 3,511 modules and 6.4 MB of Hermes bytecode. Web export passed with 27 static routes including `/vault`. Runtime evidence is tracked separately in the [release runbook](VAULT_RELEASE.md).
- Crypto-memory tests verify bounded exact-length CSPRNG outputs, fail-closed provider errors and zeroing of copied key buffers on success and failure. No native Android device or browser runtime crypto interoperability test was performed. Physical Android layout, biometrics, file pickers, preview/export/restore, hosted Supabase Storage API behavior and actual upload remain unverified; migration deployment and read-only postcheck are complete.

### DV-BUG-001 — Android Vault setup delay

The owner reports preview build 8 remained on “Setting up…” for more than three minutes on a OnePlus 13R; after force-stop/reopen, setup was still uninitialized. A production read-only aggregate query found zero Vault envelopes, settings, usage rows, entries, folders, unfinished reservations, initialization events and Vault Storage objects. The setup path performs PBKDF2-HMAC-SHA-256 in Noble JavaScript at 600,000 iterations, then two Expo Crypto AES-GCM wraps, then the atomic `initialize_vault` RPC. Noble yields to the host scheduler every 10 ms by default, but the PBKDF2 work still occupies the JS executor in CPU-bound slices. The exact stalled stage is not confirmed: no Android device/logcat was available. Safe timing and visible progress are now instrumented; see the [Vault bug tracker](VAULT_BUGS.md). Do not lower the KDF work factor.

## Deployment status and immutability

Migration 011 is deployed and the owner-run `-VerifyVault011Snapshot` postcheck passed against the Stage A checkpoint. The project’s live migration history was independently read and matches local migrations 001–011. Do not edit migrations 001–011; any database correction requires a new migration beginning with 012. The pre-011 archive and checkpoint remain outside the repository. Do not enable real document use until synthetic hosted tests, both Expo exports and physical Android tests pass. Do not upgrade the plan automatically.
