# LifeOS

An Android-first personal workspace for tracking money, reviewing upcoming payments and keeping encrypted documents. The Expo client also runs in a desktop browser. Finance uses integer paise, and the Vault encrypts content and metadata on the client.

**V1 is in acceptance testing.** The web client has been exercised locally. The Android previews and the working tree differ. Check [live progress](LIVE_PROGRESS.md) for the current task and [engineering notes](PROGRESS.md) for build identifiers, deployment history and remaining approvals.

![Financial reports in a local Edge session using synthetic data](docs/design/reports-desktop.png)

[View the narrow layout](docs/design/reports-narrow.png) · [See the implementation map](docs/architecture/V1_IMPLEMENTATION.md) · [Review local evidence](docs/architecture/V1_VALIDATION.md)

## What you can do

- **Home** shows cash flow, budgets, recent activity and in-app reminders. Hide balances to suppress sensitive details. Vault storage is checked on demand.
- **Finance** tracks transactions, accounts, categories, recurring payments and goals. Review a category suggestion before accepting it. Explore monthly trends, export filtered CSV files and inspect a seven-day estimate.
- **Vault** protects documents and notes with a passphrase and a separate recovery key. Review expiry dates while unlocked. Keep your recovery key outside the app.
- **Offline expenses** on Android use an encrypted, owner-specific queue. Check pending status before entering an expense again. Other operations may require a connection.

Statement review accepts CSV, XLSX and text-based PDF files. Hosted confirmation and rollback depend on draft migration 012. Keep testing those operations in a disposable environment until the hosted migration is approved and verified.

## Local development

Use Node.js 24 with npm. From a fresh checkout, run these commands in PowerShell.

```powershell
Set-Location apps/client
npm ci
npm run typecheck
node --test --test-concurrency=3 tests/*.test.mjs
```

The lockfile includes the SheetJS distribution. If the package host is unavailable, restore access to that source before installing. Keep the pinned version and integrity metadata.

For an interactive browser session, use an isolated development Supabase project with the expected schema. Set `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` in your shell or an ignored `apps/client/.env.local`. Both values ship in the bundle. Use only the project's public client key. Never put a privileged key, database password, Vault key or real statement into the client.

```powershell
npm run web
```

The web server is for local development. For tests that need no Supabase account, use the [isolated verification procedure](docs/architecture/V1_VALIDATION.md). Android uses custom native code and SQLCipher, so use an approved native build for device acceptance. See the [Android checklist](ANDROID_REGRESSION_CHECKLIST.md) and [deployment guide](docs/architecture/DEPLOYMENT.md).

## Release boundaries

Production migrations 001–012 passed verification. A temporary account confirmed authenticated Statement Import, replay, history and rollback. Cleanup restored the original data fingerprint. Earlier Android previews passed PDF and JPEG transfer and biometric checks. See the [validation record](docs/architecture/V1_VALIDATION.md) for outstanding device checks. Web publication is deferred until V1 acceptance. The cost target remains ₹0.

## Read in this order
1. [Project context and decision status](PROJECT_CONTEXT.md)
2. [Product requirements and priorities](PRD.md)
3. [Architecture and critical review](ARCHITECTURE.md)
4. [Database design](DATABASE_SCHEMA.md) and [API contracts](API_CONTRACTS.md)
5. [Design system](DESIGN_SYSTEM.md), [screen map](SCREEN_MAP.md) and [visual wireframes](docs/design/WIREFRAMES.html)
6. [Security](SECURITY.md), [technology choices](TECH_STACK.md) and [deployment/cost assessment](docs/architecture/DEPLOYMENT.md)
7. [Roadmap and milestone gates](ROADMAP.md)
8. [Phase 0 completion checklist and review gates](docs/requirements/PHASE_0_REVIEW.md)

## Supporting designs
- [Offline recording and synchronization](docs/architecture/OFFLINE_SYNC.md)
- [Smart Reminders & Insights architecture](docs/architecture/AUTOMATION.md)
- [Proposed Intelligent Statement Import](STATEMENT_IMPORT.md)
- [Private document storage](docs/architecture/VAULT.md)
- [Testing and restoration strategy](docs/requirements/TESTING.md)
- [Architecture decision records](docs/decisions/ADR.md)
- [Verified source register](docs/requirements/SOURCES.md)
- [Contribution rules](CONTRIBUTING.md) and [change log](CHANGELOG.md)
