# Deployment, costs and operations

## 2026-12-21 17:06:11 IST · Web-first release workflow

Use isolated web tests for routine changes. Keep device-only checks separate. Reserve Expo builds for an approved candidate. Use the Android 1.0.0 build 2 APK for the current testing cycle.
The private web candidate for 0243021 includes the revised Home, Finance, Vault, Quick Add navigation. The configured export guard passed with 73 files and 28 HTML pages. All 17 protected routes required sign-in without live requests. Recovery layout passed at four widths. All ZIP entries matched the export. ZIP SHA-256 8EEA10EA3FF67A4CB1B8FE75140D5982A2B6E98D329D663AC65E685ADE93FA3B.
Before publishing, confirm the address and release authorization with the owner. The proposed lifeos-saaketh36.pages.dev address is unreserved. Verify free account capacity, auth redirects, recovery email and dynamic routes on the approved host. No public site or hosted configuration changed.
## 14 December 2026 · local web release checks

Cloudflare Pages remains a candidate. No web site was published or connected. Recheck the actual free account and the owner-approved domain before release.

The Expo client uses static HTML output. Build with the web platform alone in a fresh folder. A combined Android and web export includes a native Hermes bundle and fails the web check. Keep all staging folders outside version control. From the repository root, run the checks below using the same public variables as the build.

```powershell
node --test scripts/web/verify-export.test.mjs
node scripts/web/prepare-pages.mjs "$env:TEMP/lifeos-tools/web-release"
node scripts/web/verify-export.mjs "$env:TEMP/lifeos-tools/web-release"
```

The checker reads the directory without uploading or modifying it. It checks required routes, referenced bundles, public configuration, file types and sizes, and common private credential patterns. It cannot prove that every byte is safe to publish. Review the final file list and authentication configuration separately.

For local tests, generate a separate web-only export with endpoint `https://lifeos-test.supabase.co` and public placeholder `sb_publishable_syntheticTestOnly`. Pass `--synthetic` to the checker. This mode is never a release authorization. The exported `verifyRoutes(browser, root)` in `scripts/web/verify-routes.mjs` takes an isolated Playwright browser and this synthetic directory. All browser requests are intercepted. No email, hosted session or password change is needed.

- The [Pages Free limits](https://developers.cloudflare.com/pages/platform/limits/) are 20,000 files and 25 MiB per asset. The synthetic output had 73 files including 28 HTML routes. Its largest asset was 1,654,961 bytes.
- [Pages routing](https://developers.cloudflare.com/pages/configuration/serving-pages/) matches extensionless paths and uses the root fallback when no top-level 404.html exists. The export has a literal transaction/[id].html template. Test a real dynamic URL on the approved hostname before relying on this fallback. A signed-out redirect alone cannot prove that a signed-in deep link retains its ID.
- Local Edge checks covered a signed-in synthetic transaction ID on direct entry and reload, signed-out routes, an expired callback, a same-origin /reset-password redirect and one PKCE exchange with the synthetic service. Verify real HTTPS, headers, the Supabase redirect allowlist and a test recovery email only within the applicable approval gates.

## Previous deployment planning · 24 November 2026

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

Expo generates static HTML routes. Load protected content after authentication and keep secrets and personal records out of build output. Configure route fallback deliberately rather than assuming static host defaults. Add a tested CSP, nosniff and referrer policy; tighten script directives based on actual export requirements.

## Operations and recovery
Check database/storage/build quotas monthly and before bulk imports. Alert locally in the app at 70% and 85% of the app quota; block new uploads at its hard cap. Track provider usage separately. Do not set up an automation service as part of this planning task.

Target finance backup RPO 24 hours and restore RTO 4 hours once an operator routine exists; these are goals, not achieved guarantees. Before that routine is proven, daily-use release is blocked. Keep encrypted rolling copies (7 daily, 4 weekly where disk permits), and quarterly restore drills plus a drill before major migrations. A stopped personal laptop can miss a backup; expose actual last successful capture time. No paid backup service or unattended schedule is assumed.


## Configured sign-in checks

Run `node scripts/web/check-signed-out.mjs DIRECTORY` with the same public variables used to export the configured site. Set LIFEOS_BROWSER_TOOLS to a directory with playwright-core installed. The check launches an isolated Edge context, serves the prepared files and their 302 redirects on loopback and fails if a protected route does not show sign-in or tries an external request. Test live hosting and authenticated redirects separately after approval.

## 2026-12-21 20:45:14 IST · Pages candidate

Run `node scripts/web/prepare-pages.mjs DIRECTORY` before the signed-out check. Keep _redirects at the archive root to handle trailing slashes and nested index.html bookmarks. Use LifeOS-Web-1.0.0-2b8b088-pages.zip (74 verified files, SHA-256 92E2C18DF6C721AA12882B8DADD671804258EC192BF8A44C30CDE2067042AA6F). This supersedes the earlier archive without redirects. Confirm the public address before publishing. Verify HTTPS, bookmarked routes, Supabase redirects, sign-in and email recovery on the approved host.

## 2026-12-21 21:33:26 IST · Oracle private V1 staging

The selected host is an Oracle Always Free E2.1.Micro in the home region with one 50 GB boot disk. The static client uses the existing Supabase backend. Keep SSH restricted to the operator address and verify its host key against the Oracle console. Keep credentials, tunnel details and build archives outside Git.

1. Use the verified 74-file candidate above. After preparing the redirect rules, run `node scripts/web/private-nginx.mjs DIRECTORY` with the same public export variables. Save stdout only on success. This generates a loopback-only Nginx server block.
2. Compare the archive digest on the host before extraction. Serve only the extracted web directory at `/srv/lifeos/web`. Disable the default site, check `nginx -t` and confirm the sole web listener is 127.0.0.1:8080.
3. Forward an unused local loopback port through SSH to that listener. Run `node scripts/web/check-signed-out.mjs DIRECTORY PORT` using that local port. The default without PORT still uses a local simulation.
4. Public release requires address approval, TLS with automatic renewal, scoped ingress, Supabase redirect review and hosted authentication checks. Keep this private configuration for rollback. No automatic publication from Git.

## 2026-12-21 22:07:55 IST · LifeOS V1 on Vercel Hobby

Vercel replaces Oracle as the web release target. The Oracle VM remains private pending a separate decision on cleanup. Keep the LifeOS name.

Run `node scripts/web/prepare-vercel.mjs EXPORT NEW_PROJECT_DIRECTORY` with the verified public client variables. Use a fresh isolated directory outside Git, separate from the export. The generated Build Output API v3 package contains 73 static files and 41 routing rules for this release, including bookmark redirects and the transaction fallback. Compare static files against the approved archive excluding _redirects.

Verify the personal Hobby scope and deployment protection before upload. Use only the generated project directory with `vercel deploy --prebuilt`. Do not upload the workspace or create an unprotected preview. Confirm the public address before production. Recheck HTTPS, bookmark routes, asset loading, Supabase redirects and account recovery on the approved host.

## 2026-12-21 22:13:58 IST · LifeOS V1 public release

The owner approved https://lifeos36.vercel.app on Vercel Hobby. Release from staging 5271562 used the verified prebuilt output. Deployment dpl_2xpXBXMjGtZvNeA2Ub8AG2QuavoX was promoted after a protected staging check. The temporary automation bypass was revoked and its absence verified. Keep the Oracle fallback private. Git pushes do not publish this release automatically.

Supabase now allows the exact https://lifeos36.vercel.app/reset-password callback. The default site URL and prior redirects were preserved. To repeat the signed-out checks, run `node scripts/web/check-signed-out.mjs DIRECTORY --production` with the original verified export including _redirects and public build variables. This loads the fixed public origin and blocks external API requests. Live checks passed for 51 signed-out URLs, four recovery layouts, 38 redirects with queries, 72 direct files and the transaction route fallback to index.html. Signed-in checks and a real email round trip remain unverified for this hostname.
