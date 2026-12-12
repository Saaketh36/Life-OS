# LifeOS Intelligent Finance engineering audit

27 November 2026 · Local source and verification

The later Secure Digital Vault review is documented in its [separate security report](docs/architecture/VAULT_SECURITY_REPORT.md).

## Release status

The owner reports that hosted migrations 001–009 and production security/schema checks passed, and that the PostgreSQL 17.12 backup was verified. The audit used the repository and isolated local fixtures. The existing Android preview `fb2f102a-af5f-4673-9bb1-709a99c9f13a` was submitted before these changes. Last owner-reported status was `in queue`, app version `0.1.0`, version code `1`. Expo DNS failed when looking up its latest status and snapshot metadata. The local client HEAD was `3f94617b41d6f616ccf8c62c5275fd36fed53789` with a dirty worktree. It cannot establish the exact archived contents of the preview.

The existing preview can run the initial device checks. The Android storage fix and the other client changes require an updated APK for installed-device verification. The recurrence SQL proposal also needs its own release decision. No EAS submission or production database operation was performed during this audit.

The audited client source/config snapshot is `f2befbb3540c008050759f9de1bec6ca0416449b7704cb0f9e512c76749bbf03` (SHA-256 of 69 sorted relative paths and file SHA-256 digests from `app`, `src` and the explicit client configuration/package files). It excludes `.env`, dependencies, tests and generated output. It identifies the local audit inputs for a potential follow-up build.

## Findings and changes

| Priority | Finding and root cause | Disposition |
|---|---|---|
| P1 | Native classifier settings could use browser storage because React Native defines a `window` alias. A pending action could also resolve a new user after an account switch. | Choose storage by `Platform.OS`, use Android SecureStore, and bind local operations to the owner from the active authentication boundary. Test owner switching, reset and persistent backing storage with fakes. |
| P1 | Finance requests could wait indefinitely. An ambiguous PostgREST or network error was treated as a rejection by transaction creation/voiding, and other forms used message matching or discarded their request keys. | Add a bounded mutation helper and typed rejection. Retain the request ID and frozen payload when a result is uncertain for transaction, account, category, budget, recurrence and goal forms that support same-request retries. Block concurrent submissions in the principal write flows. An interrupted app process still loses the in-memory retry request. |
| P1 | Transaction tag edits could replace existing links with an empty list before the original tags finished loading. | Require a successful tag load before a new tag write, keep the exact target for retry, and reset detail state when the transaction ID changes. |
| P1 | Report totals could be labeled with draft dates. Export and goal progress could use incomplete paged data. Tag filtering requested a large list of IDs and passed it back in a URL, with a row-limit/URL-length failure mode. | Report labels and CSV use the loaded range. Exports and goal contributions check page counts, sizes and IDs. Match tags in the history query using the existing foreign key and a PostgREST inner join. Hosted PostgREST/device smoke for the changed filter remains pending. |
| P1 | Recurrence save resets the anchor day when it rewrites an already clamped February date. It also checks mutable dependencies before reading an idempotent receipt. | Draft SQL preserves the anchor when the frequency and date are unchanged and replays a committed receipt before mutable validation. The draft passed isolated tests and is outside the deployed migrations directory. Existing drifted anchors require an owner-selected date. |
| P2 | Merchant substring matches and the Naive Bayes class prior could recommend irrelevant categories. Finance also selected the first category when no choice existed. | Match whole phrases, abstain when no trained tokens match, and require a chosen category or explicit suggestion confirmation before a new non-transfer write. |
| P2 | Several calendar checks accepted normalized impossible dates. Iterating an offset could land on the wrong day when a timezone skipped midnight. | Use strict calendar dates and cover skipped, repeated and missing civil midnights. Allow the exact highest paise amount permitted by the backend for client input. |
| P2 | Mounted protected routes subscribed independently to Android application state. The browser classifier reset had no dialog because the React Native web `Alert` shim is a no-op. Goal details also accepted stale history responses. | Subscribe once at the root, ignore a stale session-restore rejection after an auth event, use an inline reset confirmation, and discard superseded goal detail responses. |
| P2 | A build could accept a server key configured under the public Supabase variable, and CSV relied on a transitive Expo package. | Expo configuration rejects values other than publishable or legacy anon keys. Declare the already-installed and locked `expo-file-system@58.0.14` as a direct dependency. |

## Scope reviewed

- Expo Router root, tabs, private routes, dashboard and quick add, transaction details, finance history and all Finance module screens. Reviewed SafeAreaProvider, scroll containers, keyboard settings, Android filesystem calls, loading and navigation guards, and the route error boundary. Gesture behavior, font scaling, memory pressure and true startup performance require a device.
- Auth boundaries, PKCE recovery and storage, native session refresh, error sanitization, environment and build configuration. Finance mutations use owner-scoped RPCs. Local tests cover unauthenticated access, cross-owner reads, blocked table writes, stale revisions, replay, transaction void audit, transfer totals, budget/analytics, recurrence and goal allocation. Catalog assertions cover 10 finance RLS/policy/grant rows, 10 RPC permissions, 54 schema checks and five constraints. The production verification result is owner-reported.
- All nine deployed migration files were reviewed without edits. Existing `SECURITY DEFINER` RPCs qualify object names, check the caller and set an empty search path. History filters validate identifiers before constructing the account filter. Existing transaction writes use operation IDs and stored receipts. No live credentials, financial records or keys were printed.
- Review limits include independent SQL checks versus real PostgREST routing, lack of a physical Android trace for the earlier crash, and no live authenticated browser run. Some list reads still rely on the Data API row cap. Restoring an archived account and correcting historical records deserve concurrent archive/edit coverage. The existing budget and transaction-edit RPCs validate active references without taking all the same locks as the archive RPCs. Treat their possible interleavings as a release review item and test with two isolated sessions before proposing any wider locking change.

## Performance observations

- Selectors in History, Reports, Recurring, Classification and Transaction Details now issue two requests for account/category choices instead of six for the full Finance snapshot under a healthy connection. Finance also starts unrelated reads in parallel with the reporting timezone read.
- A full 2,000-transaction CSV range now needs at most four 500-row history requests using the loaded reporting timezone. Previously, 20-row paging could use 100 history requests and 100 profile requests. Tag filtering removes an extra ID query. These counts follow from the request paths. Device latency, memory and scrolling were not measured.
- The forecast uses a single date formatter for the history loop and computes range boundaries once. The Hermes export stayed at approximately 6.1 MB. Web exports 27 routes. No wall-clock performance claim is based on bundler duration.

## Synthetic evaluation

The Naive Bayes fixture uses 12 training examples and 12 held-out descriptions with intentionally separable words. It obtained 12/12 correct including three abstentions. Precision and recall were both 1.00 for each represented class. The labelled correction path is manual through Training example, and transaction confirmation does not automatically add user notes to training. Web intentionally keeps profiles within the current tab. Physical SecureStore behavior and model accuracy on real owner data are unverified.

| Expected / predicted | Food | Commute | Utilities | Abstain |
|---|---:|---:|---:|---:|
| Food | 3 | 0 | 0 | 0 |
| Commute | 0 | 3 | 0 | 0 |
| Utilities | 0 | 0 | 3 | 0 |
| Abstain | 0 | 0 | 0 | 3 |

The forecast scored MAE/RMSE of 0/0 paise per day on a stable held-out week and 700/700 paise per day when every held-out day spent ₹7 more. Tests exercised large exact amounts, no-spend days, voids, transfers, outliers, insufficient data and the year boundary. The model uses historical weekday net flow. Future scheduled occurrences are excluded and labeled as such. These synthetic results illustrate the method's response to stable and shifting spending.

## Commands and outcomes

| Command | Result |
|---|---|
| `npm run typecheck` and `node --experimental-strip-types --test --test-reporter=tap tests/*.test.mjs` from `apps/client` | Passed. 76/76 client tests, up from 62. The production history repository test used the installed Supabase SDK with a mocked fetch. |
| `supabase/tests/run_local_finance.ps1` from the project root | Passed on PostgreSQL 16.14. Baseline `PASS\|251\|0\|none`, finance suites, draft recurrence rollback test and consolidated catalog assertions. The production count/history overall row fails by design on the local fixture. A redirected run stalled before tests. The direct runner recovered and completed. |
| `expo export --platform web --output-dir <temporary folder>` | Passed. 27 routes. A scan of 25 web JS bundles found zero privileged Supabase key patterns. |
| `expo export --platform android --output-dir <temporary folder>` | Passed. One 6,077,305-byte Hermes bundle. A raw byte scan flagged joined bytes next to an SDK prefix. Hermes disassembly showed 35,070 distinct string entries, one standalone prefix and zero privileged key patterns. |
| Expo local config, synthetic forbidden-key check, PowerShell parser and `git diff --check` | Passed. The installed Expo config command refused the synthetic server key. Git reported existing LF/CRLF notices. |
| `npm run lint` | Unavailable. The repository has a script but no installed ESLint. |
| `npm audit --package-lock-only --json --fetch-retries=0 --fetch-timeout=5000` | Exit 1 without advisory results from this environment. Vulnerability status remains unverified. |
| EAS `build:view fb2f102a-af5f-4673-9bb1-709a99c9f13a --json` | Blocked by `ENOTFOUND api.expo.dev`. Latest status and signed APK URL remain unverified. |

## Modified and new files

- Client app screens: `_layout`, `(main)/finance`, `finance-accounts`, `finance-categories`, `finance-classification`, `finance-goals`, `finance-history`, `finance-recurring`, `finance-reports`, `transaction/[id]`.
- Client data/auth and domain: `AuthBoundary`, `dashboardData`, `expenseClassifierProfile`, `expenseClassifierProfileContract`, `expenseClassification`, `financeAccounts`, `financeCategories`, `financeAdvanced`, `financeAnalytics`, `financeAnalyticsContract`, `financeContract`, `financeForecastRepository`, `financeHistory`, `financeRepository`, `financeTags`, `money`, `sevenDayForecast`, `localDateBoundary`, `reportingPeriod`. New shared finance helpers: `financeMutation`, `financePages`.
- Client configuration and tests: new `app.config.ts`, existing `package.json` and lockfile, new `finance-audit.test.mjs`, `finance-history-request.test.mjs` and `intelligent-finance-evaluation.test.mjs`.
- SQL: recurrence draft, later staged as [migration 010](supabase/migrations/202611270010_finance_recurring_anchor_and_replay.sql), [upgrade regression](supabase/tests/recurring_proposal_assertions.sql), and local test runner integration.
- Project documentation: this audit, [Android checklist](ANDROID_REGRESSION_CHECKLIST.md), PROGRESS, README, CHANGELOG, ROADMAP, ARCHITECTURE, PROJECT_CONTEXT, PRD and the ADR register.

## Open release items

1. Open the existing build in the signed-in Expo dashboard. When it is available, install over LifeOS on the OnePlus 13R, run the physical checklist, and record results against that build ID.
2. Review the audit to decide on one consolidated follow-up APK. A build from the audited source is required to verify its Android classifier, retry, report and tag fixes. Preserve zero expenditure. The recurring SQL draft needs separate review before it is placed in the migration chain.
3. Keep Android P0 open until the APK containing the required changes passes physical testing. If the old or updated preview exits, attach the smallest sanitized Logcat trace that contains the failure.

## Expo SDK 58 dependency security review (27 November 2026)

### Result

The required Expo SDK 58 versions are installed and consistent with the lockfile: `expo@58.1.0`, `expo-crypto@58.0.9`, `expo-file-system@58.0.15`, and `expo-router@58.0.33`. `npm ls` and a manifest/lockfile range check pass. The owner reports an online `expo install --check` success and Expo Doctor 20/20. From this restricted environment, the local Expo compatibility check used the SDK's installed bundle map in offline mode. An online Doctor executable is not installed here.

### Advisory path and reachability

The locally installed dependency chain is `expo@58.1.0` -> `@expo/fingerprint@0.22.0` -> `minimatch@10.2.6`. The fingerprint package declares `minimatch ^10.2.6`; the root project has no minimatch override. The owner reports three moderate audit findings for GHSA-g3hv-75wg-m249. The advisory describes excessive CPU and memory use when an attacker-controlled glob pattern is processed at optimization level 2 or higher; 11.0.1 is the patched release.

Expo's SDK 58 issue states that the affected libraries use this dependency in development/build tooling, not in production app code. Expo maintainers explicitly retain the minimatch 10 range because the 11 major has breaking changes, and describe the advisory as not a production-app vulnerability for these integrations. LifeOS application source/config has no direct import of minimatch or Expo fingerprint. Therefore the finding is not reachable from ordinary authenticated app input. It remains an advisory on local/EAS build tooling if hostile glob patterns are introduced into build inputs.

### Remediation decision

No npm override was added. Forcing minimatch 11 would violate `@expo/fingerprint`'s declared `^10.2.6` dependency and lacks compatibility evidence; Expo's maintainers cite breaking changes. Do not run `npm audit fix --force`. Wait for an Expo SDK 58-compatible fingerprint/tooling update that removes or raises the affected dependency range, then repeat Expo Doctor, npm audit, all client tests, and Android/web exports before changing the lockfile. The present moderate tooling advisory is documented as residual risk.

The agent could not retrieve fresh npm audit results because `registry.npmjs.org` failed DNS resolution. The owner-provided three-moderate result is recorded as owner-reported, not independently reproduced. No production database operation, EAS build action, app feature change, or override was performed.

### Regression validation

- `npm run typecheck` — passed.
- `npm test` — 76/76 passed, including authentication/recovery/session restoration, route build coverage, Android classifier SecureStore persistence and owner isolation, and CSV SAF grant/write/cancel behavior.
- `expo install --check --npm` — passed against the installed SDK map in offline mode (warning: online version metadata unavailable).
- `expo export --platform android` — passed; one 6.1 MB Hermes bundle.
- `expo export --platform web` — passed; 27 static routes, including authentication, finance classification/reports, and transaction detail.
- `npm audit` — unavailable in this environment (`ENOTFOUND registry.npmjs.org`).

The sixth Android APK remains in progress according to the owner. No seventh build is warranted by this build-tool-only advisory alone. Confirm the in-progress build used this lockfile; use it for physical testing after completion. A new APK is only needed if that build predates these dependency updates or physical testing finds a defect.
