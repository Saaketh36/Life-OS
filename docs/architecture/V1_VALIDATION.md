# V1 validation record

14 December 2026 · local development evidence. [Android runtime report](ANDROID_RUNTIME_TEST_REPORT.md) covers physical observations. A local simulation never closes a hosted or physical acceptance gate.

## Reproduce the isolated checks

Use the client lockfile dependencies and Node 24. Start at the checkout root. This PowerShell example uses a fresh output directory, fake public configuration and an existing test-tools directory containing Playwright Core. The default browser channel is Edge. No credentials, account, phone or network service are needed for the simulated requests.

```powershell
$ErrorActionPreference = 'Stop'
$out = Join-Path $env:TEMP ('lifeos-synthetic-' + [guid]::NewGuid().ToString('N'))
$env:LIFEOS_BROWSER_TOOLS = Join-Path $env:TEMP 'lifeos-tools/browser'
node --test scripts/web/verify-export.test.mjs
if ($LASTEXITCODE) { throw 'Export guard failed' }
Push-Location apps/client
try {
  node node_modules/typescript/bin/tsc --noEmit
  if ($LASTEXITCODE) { throw 'TypeScript failed' }
  node --test --test-concurrency=3 tests/*.test.mjs
  if ($LASTEXITCODE) { throw 'Client tests failed' }
  $env:EXPO_NO_DOTENV = '1'
  $env:EXPO_OFFLINE = '1'
  $env:EXPO_NO_TELEMETRY = '1'
  $env:EXPO_PUBLIC_SUPABASE_URL = 'https://lifeos-test.supabase.co'
  $env:EXPO_PUBLIC_SUPABASE_ANON_KEY = 'sb_publishable_syntheticTestOnly'
  node node_modules/expo/bin/cli export --platform web --max-workers 2 --output-dir $out
  if ($LASTEXITCODE) { throw 'Export failed' }
} finally {
  Pop-Location
}
node scripts/web/check-client.mjs "$out" --scale
if ($LASTEXITCODE) { throw 'Browser regression failed' }
```

Use a dedicated temporary PowerShell session for this procedure and close it when finished so synthetic settings cannot reach another build. Set `LIFEOS_BROWSER_TOOLS` to the existing tools project on other machines. Omit `--scale` for the functional smoke test alone. The verifier refuses a mixed web/Android export. Never publish this synthetic bundle.

### Demonstration sequence

1. Follow a private transaction link signed out, then confirm that the synthetic signed-in navigation preserves its transaction ID after a reload.
2. Change the reporting month, hide balances, dismiss and restore a reminder. Check that Home's storage summary requests no Vault items.
3. Review CSV mapping. Interrupt and resume an import in the mock backend, then check operation identity and rollback. Export a separate filtered Finance report and verify the actual downloaded bytes, including formula protection and the exclusive end date.
4. Initialize a disposable in-memory Vault. Exercise wrong-passphrase handling, lock, retry, a dropped Storage response and a failed note write. Check PDF, PNG and Unicode note exports byte-for-byte. Remove the synthetic objects and verify zero simulated usage.
5. Reopen the report on a narrow viewport. Check the selected filters and recover from an invalid end date using **This month**.

## Vault capacity

Three headless Edge passes per variant used 1,000 synthetic notes generated through the client encryption service, a 360 × 800 viewport and intercepted local data. Unlock time starts immediately before the unlock click and ends when the first title is visible. Search includes filling the search input, removal of the first result and visibility of the last matching title. The figures include automation overhead. Do not extrapolate them to a phone or production network.

| Variant | Visible list rows | DOM elements | Median unlock to first item | Median search |
| --- | ---: | ---: | ---: | ---: |
| Original full render | 1,000 | 16,161 | 5,510 ms | 507 ms |
| Pages of 20 | 20 | 470 | 3,906 ms | 57 ms |
| Pages plus bounded decryption | 20 | 470 | 3,891 ms | 56 ms |

The main measured change follows pagination. The additional timing difference between the last two variants is too small to attribute to the concurrency change. A separate instrumented service test reduced peak concurrent metadata calls from 65 to 16 on a 65-entry list. It also checked cleanup and failure on an altered authentication tag. Paging bounds rendered controls. The unlocked client still loads and searches the entire authorized metadata list.

## Classification and forecasting

Run `node --test apps/client/tests/intelligent-finance-evaluation.test.mjs` for the exact synthetic fixtures. These data are intentionally small and separable. The results do not measure personal accuracy.

- The local classifier checks user rules and a classical text model. Twelve synthetic training examples covered food, commute and utilities. Each class had three correctly classified held-out examples, with precision, recall and F1 of 1.0 per class. Three additional ambiguous or unsupported cases were left unclassified. The score range for classified examples was 0.800–0.931. Treat scores as model outputs, not calibrated probabilities.
- The seven-day forecast compares each weekday with the last four complete weeks. The flat baseline uses the 28-day mean. The previous-week baseline repeats each corresponding weekday. The table reports daily error in paise, rounded to one decimal where necessary.

| Held-out pattern | Model MAE | Model RMSE | Flat MAE | Flat RMSE | Previous week MAE | Previous week RMSE |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Stable | 0 | 0 | 171.4 | 200 | 0 | 0 |
| Rising weekly | 500 | 500 | 500 | 538.5 | 200 | 200 |
| One-off spike | 100 | 264.6 | 185.7 | 223.6 | 400 | 1,058.3 |

A four-week mean dampens a single spike but lags a steady rise. The flat baseline also has lower RMSE in the spike case. Keep historical ranges and coverage visible. A real-world evaluation requires a representative owner-approved dataset.

## Failure recovery checks

- In temporary SQLite databases, cap the page count to force a full database. Existing rows survive and retrying the rejected ID creates one row. Abort snapshot invalidation after a simulated remote posting and verify the receipt rolls back, the lease holds and replay retains one ledger effect.
- Exercise Storage rejection before removal and a lost response afterward. Committed usage remains until confirmed cleanup. Malformed or conflicting batches, stale targets and a changed account must stop before removal.
- The installed Storage SDK round-trips 10,000,028 synthetic bytes through an intercepted request with Blob construction disabled during upload. Check the octet-stream type, no-store header, no overwrite and matching hashes. Native FileReader behavior still needs a device.
- A Web Crypto client and a Node crypto client open the same synthetic Vault using canonically equivalent Unicode passphrases. The two clients exchange a PDF, PNG and Unicode note, verify exact bytes, and confirm zero simulated usage after each removal. This uses a local test backend.
- The local suite has 228 passing tests. Edge verified that the forecast fetches only ID, kind, amount, timestamp and status. Complete synthetic history produced seven estimates. Partial or duplicate history produced none. Preview 78dbac37 was submitted after 219 passed. Cleanup validation, account rechecks and the Cancel-first confirmation are local changes made after that submission. Edge verified Enter and Escape each retain the PDF, PNG and note, restore focus and make no deletion request. Explicit confirmation then removed each synthetic item.

## 21 December 2026 · Acceptance update

- Preview 78dbac37 passed the paired PDF and JPEG test and owner-reported biometric unlock. Preview ba6ea2a8 passed all six 48 dp target checks. Confirm the Cancel action on the final APK with a disposable Vault item.
- The final [inventory](../../supabase/scripts/vault_storage_inventory.sql) returned to zero after the owner removed all three test entries. PNG and exact Unicode checks passed locally. See the [runtime report](ANDROID_RUNTIME_TEST_REPORT.md) for the scope of physical testing.
- Migration 012 passed the hosted postflight. Authenticated import and rollback were verified with a temporary account and cleanup was confirmed. The browser suite also covered passphrase rotation, recovery and two simultaneous synthetic owners. Physical screen-reader, offline account transition, recovery and final APK checks remain open. Web publication is deferred.

### Isolated virtual screen reader

Use the synthetic export in `$out` and the existing Playwright Core setup in `LIFEOS_BROWSER_TOOLS`. Install the optional checks outside the application.

```powershell
$env:LIFEOS_A11Y_TOOLS = Join-Path $env:TEMP 'lifeos-tools/a11y-v1'
npm install --prefix "$env:LIFEOS_A11Y_TOOLS" --ignore-scripts --no-audit --no-fund @guidepup/virtual-screen-reader@0.33.0 axe-core@4.14.1 esbuild@0.28.2
node --experimental-strip-types scripts/web/check-client.mjs "$out" --reader
```

The harness compares expected text with Guidepup virtual speech and the browser accessibility tree. It runs nine axe rules on each screen. Inside a focused dialog the reader checks reachability of the required actions. Keyboard cancellation and focus are tested separately. Android TalkBack speech and gesture navigation still require device verification.

### Signed-out release candidate

Run `node scripts/web/check-signed-out.mjs "$out"` against a local web export with the matching public Supabase URL and publishable key in the build environment. Keep the synthetic and configured exports separate. The release guard rejects synthetic configuration. The test browser blocks external requests, opens password recovery and returns without submitting the form. It measures seven controls at 320, 360, 412 and 1280 pixels, then checks protected routes with an empty session. This check does not send a password reset email.

### Forecast lag under rising expenses

Run `node --experimental-strip-types --test tests/seven-day-forecast.test.mjs` from `apps/client`. The rolling test evaluates eight non-overlapping seven-day horizons. Each day has a recurring weekday expense plus ₹1 more spending per elapsed day. The four-week weekday mean looks back 17.5 days on average for the first six forecasts and 24.5 for the seventh because today is incomplete. It therefore understates daily spending by ₹18.50 on average and overstates each closing weekly balance by ₹129.50 in this scenario. Adding current or future transactions to the input must leave every result unchanged.

This measures the known lag of the current method on a controlled trend. These numbers do not estimate an actual user's forecast error. Real-world acceptance still needs representative held-out transaction history.

### Browser reminder and account isolation

The synthetic Edge suite opens two independently signed-in tabs for one synthetic user. After both dashboards load, Playwright switches the browser context offline. A dismissal in the first tab and a restore in the second must propagate without reload. The test restores connectivity in cleanup. The browser uses local storage within one browser profile and origin. This test covers already-open pages, not offline startup or cross-device delivery.

The same suite signs out locally, switches to a second synthetic user in the same tab and then returns to the first user. It checks each account’s reminder history and classification rules. The server responses are fixtures. Android SQLCipher outbox behavior still needs separate device evidence.

### Direct links and keyboard navigation

The synthetic web suite opens a transaction by ID and reloads it. Pressing Enter on Back to history must reach transaction history. At 320px, the suite loads each of the ten Finance destinations directly and returns with Enter. It verifies named headings in the browser accessibility tree, compares title line height to font size and checks horizontal fit. The category controls must each measure at least 48 by 48 pixels. Quick Add must dismiss to Home on Escape and also via Cancel at 568 by 320. These route fixtures intentionally omit some data services. Passing navigation does not validate the individual write operations.
