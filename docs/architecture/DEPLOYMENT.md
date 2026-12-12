# Deployment, costs and operations
Verified documentation snapshot: 24 November 2026. No accounts inspected, billing enabled or resources deployed. Recheck limits and actual account checkout before activation.

## Deployment topology
Android APK is signed and installed directly. Static Expo web output deploys to a free pages.dev address. Both clients access Supabase Auth/PostgreSQL directly under RLS; Vault clients use authenticated Supabase Storage with client-side encryption. FastAPI, Render workers, Cron dispatch and configurable workflow transport are not required for V1 and are deferred to a separately reviewed V2. V1 reminders are centered in-app; reliable background scheduling is not promised until measured on target platforms.

## Cost/limitation assessment
| Service | Published free allowance / restriction | LifeOS response |
|---|---|---|
| Supabase | 500 MB database; 5 GB egress plus 5 GB cached egress; two active free projects; inactivity pause possible; no automatic backups included | One personal environment plus local tests, size monitoring, independent backup; no keep-alive trick |
| Supabase Auth email | Built-in mail only to organization team addresses, currently two messages/hour, best effort | Owner-only alpha and tested recovery; general reliable email remains unresolved without a separate delivery service |
| Cloudflare Pages | 500 builds/month, one concurrent build, 20-minute build timeout; 20,000 files and 25 MiB per asset | Static export, release-focused builds, no private data in output; no paid domain |
| Render free web | Sleeps after 15 idle minutes; wake roughly one minute; 750 shared instance hours/month; ephemeral disk; bandwidth/build limits | Finance independent; show vault warm-up; durable jobs in DB; no local uploads/SQLite persistence |
| Expo EAS Free | Published 15 Android and 15 iOS builds, low-priority queue | Android only; batch release builds; local Gradle fallback |
| B2 candidate | First 10 GB storage, egress up to 3× average storage, account/cap conditions | Start evaluation without card where supported; app quotas and provider caps; not selected |
| R2 candidate | Standard 10 GB-month, 1M A/10M B operations, direct egress free; subscription checkout | Never activate usage-based billing automatically |
| GitHub private repo/Actions | Exact account minutes/storage allowance not verified here | Private repo required; keep checks lean and inspect account quota before CI builds; local checks remain fallback |

Sources: [S2–S6, S14–S18](../requirements/SOURCES.md). No fixed monthly bill is promised. Provider limits/behavior can change; app usage caps do not cap all provider request charges. For Supabase/Pages/Render/EAS, payment-method requirements can depend on account verification; account onboarding is unverified. Stop if a setup flow would enable payment or billable overages without authorization.

Render documentation cautions against production use of free instances. LifeOS on that tier is a personal best-effort deployment; production hardening improves correctness, not service guarantees.

## Environment and secrets
Phase 1 public client settings: Supabase project URL, publishable key and app environment identifier. These are public configuration; RLS supplies authorization. Server-only later settings: trusted issuer/JWKS, scoped storage credentials/bucket/region, internal dispatch secret and any narrowly required privileged DB key. Do not put server secrets under EXPO_PUBLIC_*.

Create .env.example with names only in Phase 1; ignore .env files, keystores, exports and private documents. Validate missing configuration at startup. Development and production auth redirects are separately allowlisted; preview deployments use test data/project and cannot silently connect to personal production data.

## Release procedure
1. Run scoped checks and platform smoke tests.
2. Back up if changing persisted data; apply reviewed forward-compatible SQL migrations.
3. Build static web export from the tested commit; scan output for secrets and private fixture data.
4. Deploy to Cloudflare Pages with SPA fallback compatible with chosen Expo output mode. Test direct nested route refresh, auth callback, security headers and real browser navigation.
5. Build signed APK with the same public environment; test install/update/login on a physical Android device.
6. Record commit, lockfile, migration version, web deployment ID and APK checksum/signing identity.
7. Roll back client to previous artifact for UI defects; database rollback uses a reviewed forward fix or isolated restore, never an untested destructive downgrade.

Web default: client-rendered single output, protected content loaded only after authentication; no secrets or personal records at build time. Configure route fallback deliberately rather than assuming static host defaults. Add a tested CSP, nosniff and referrer policy; tighten script directives based on actual export requirements.

## Operations and recovery
Check database/storage/build quotas monthly and before bulk imports. Alert locally in the app at 70% and 85% of the app quota; block new uploads at its hard cap. Track provider usage separately. Do not set up an automation service as part of this planning task.

Target finance backup RPO 24 hours and restore RTO 4 hours once an operator routine exists; these are goals, not achieved guarantees. Before that routine is proven, daily-use release is blocked. Keep encrypted rolling copies (7 daily, 4 weekly where disk permits), and quarterly restore drills plus a drill before major migrations. A stopped personal laptop can miss a backup; expose actual last successful capture time. No paid backup service or unattended schedule is assumed.

