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

Run `node --experimental-strip-types --test tests/seven-day-forecast.test.mjs` from `apps/client`. The rolling test evaluates eight non-overlapping seven-day horizons. Each day has a recurring weekday expense plus ₹1 more spending per elapsed day. For this linear trend the four-week weekday median equals the mean, so the blend still looks back 17.5 days on average for the first six forecasts and 24.5 for the seventh because today is incomplete. It therefore understates daily spending by ₹18.50 on average and overstates each closing weekly balance by ₹129.50 in this scenario. Adding current or future transactions to the input must leave every result unchanged.

This measures the known lag of the current method on a controlled trend. These numbers do not estimate an actual user's forecast error. Real-world acceptance still needs representative held-out transaction history.

### Browser reminder and account isolation

The synthetic Edge suite opens two independently signed-in tabs for one synthetic user. After both dashboards load, Playwright switches the browser context offline. A dismissal in the first tab and a restore in the second must propagate without reload. The test restores connectivity in cleanup. The browser uses local storage within one browser profile and origin. This test covers already-open pages, not offline startup or cross-device delivery.

The same suite signs out locally, switches to a second synthetic user in the same tab and then returns to the first user. It checks each account’s reminder history and classification rules. The server responses are fixtures. Android SQLCipher outbox behavior still needs separate device evidence.

### Direct links and keyboard navigation

The synthetic web suite opens a transaction by ID and reloads it. Pressing Enter on Back to history must reach transaction history. At 320px, the suite loads each of the ten Finance destinations directly and returns with Enter. It verifies named headings in the browser accessibility tree, compares title line height to font size and checks horizontal fit. The category controls must each measure at least 48 by 48 pixels. Quick Add must dismiss to Home on Escape and also via Cancel at 568 by 320. These route fixtures intentionally omit some data services. Passing navigation does not validate the individual write operations.

### Original public purchase-card benchmark in Edge (c279e1f baseline)

Use the [State of Oklahoma FY2015 purchase-card data](https://catalog.data.gov/dataset/purchase-card-pcard-fiscal-year-2015), July–December CSV. Keep the file outside Git. The benchmark checks its SHA-256 before parsing and runs the application domain modules in an offline browser. It needs the same browser and esbuild directories as the virtual reader. No owner data, credentials or hosted writes are needed.

```powershell
$file = Join-Path $env:TEMP 'lifeos-public-ok-2015.csv'
Invoke-WebRequest 'https://data.ok.gov/dataset/c9f9ec72-68b1-4a44-886c-68595206afa0/resource/b6cd4d9b-bc30-4e57-ab94-8bbca277151a/download/pcard-fiscal-year-2015-july-december.csv' -OutFile $file
node scripts/web/public-accuracy.mjs $file 10 --baseline
node scripts/web/public-accuracy.mjs $file 11 --baseline
```

For each of October and November 2014, select agencies with 50–500 positive charges in the preceding 30 days. Score the first 28 posting days of the calendar month, excluding credits and blank padding. Agency membership can overlap. Processing excludes cardholder names and individual descriptions from browser inputs. Use vendor text to predict the published merchant category. Each agency trains separately on its last 200 labeled purchases from the prior 61 days. Simulate up to 100 saved mappings for unambiguous vendors observed at least twice, without keyword rules. The text-only comparison uses the same examples without mappings. No scoring labels enter that month's training. November can use October history.

| Held-out month | Agencies | Purchases | Correct / suggested | Precision | Coverage | Weekly WAPE | Previous week WAPE |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| October | 38 | 5,843 | 2,300 / 2,363 | 97.33% | 40.44% | 53.35% | 61.64% |
| November | 39 | 5,432 | 2,242 / 2,287 | 98.03% | 42.10% | 49.66% | 61.98% |
| Combined | | 11,275 | 4,542 / 4,650 | 97.68% | 41.24% | 51.71% | 61.79% |

Of 6,537 previously unseen vendor purchases, 825 of 894 suggestions matched (92.28% precision, 13.68% coverage). Without mappings the model matched 3,636 of 3,731 suggestions across all purchases (97.45% precision, 33.09% coverage). The test checks confirmation is required on every prediction.

For each of 308 agency-weeks, forecast the next seven days using 28 completed days before the origin and excluding the incomplete origin day. Compare with spending in the most recent seven completed days. WAPE is the sum of absolute weekly errors divided by total observed gross spending. No weeks were withheld. Absolute error fell by 16.32% relative to the baseline. Volatile spending still produced substantial error. Only gross outflows were evaluated. No currency conversion was needed.

Institutional purchases, simulated mappings and merchant codes differ from personal notes and categories. These figures do not measure personal accuracy, actual account balances, income, refunds or keyword-rule accuracy. Keep individual acceptance open until sufficient history and independent labels exist.

### Frozen model comparison on later public transactions

The October and November 2014 data above served as development data. On those months, 9bfb3b0 suggested 5,986 categories with 5,870 correct. This adds 1,328 correct and 8 incorrect suggestions. Weekly WAPE fell to 43.49%. These development numbers are excluded from the evaluation below.

The candidate was committed at 9bfb3b0 before scoring December 2014. The same unchanged models were then tested on September and October 2016 after December produced a mixed result. These later months are follow-up checks. The agencies may overlap between periods. The same cohort, input and scoring rules applied to both versions within each period. The 2016 files use the business unit as agency ID. Each model sees only its own agency's prior observations.

| Test period | Purchases | Coverage before → after | Precision before → after | Agency-weeks | Weekly WAPE before → after |
| --- | ---: | ---: | ---: | ---: | ---: |
| Dec 2014 | 5,257 | 45.88% → 59.20% | 97.47% → 98.04% | 144 | 49.29% → 50.04% |
| Sep 2016 | 5,771 | 41.00% → 55.59% | 97.68% → 98.44% | 152 | 44.50% → 43.76% |
| Oct 2016 | 6,038 | 44.34% → 57.34% | 98.73% → 99.02% | 148 | 51.43% → 46.44% |
| Pooled | 17,066 | 43.68% → 57.32% | 97.99% → 98.52% | 444 | 48.25% → 46.43% |

The original suggestion counts were 7,305 correct and 150 incorrect. The candidate made 9,637 correct and 145 incorrect suggestions. It abstained on 7,284 purchases. On 9,025 purchases with a normalized vendor absent from that training window, coverage rose from 12.10% to 19.96% and precision rose from 88.64% to 93.11%. Review remains mandatory. No published merchant categories are shipped in the app.

Each weekday now blends its four-sample median (75%) with its mean (25%). The historical variability calculation retains large events. Daily WAPE fell from 83.60% to 76.64%. Pooled weekly absolute error fell 3.78% relative to the original model. December weekly error increased, and a persistent trend still lags. This benchmark measures gross purchase outflows. It cannot establish accuracy for personal balances, refunds or paychecks.

#### Reproduce

Use the same tools, FY2015 file and environment as above. Fetch the four original July through October files from the [FY2017 Oklahoma catalog](https://catalog.data.gov/dataset/purchase-card-pcard-fiscal-year-2017) in a separate directory with their published filenames. The downloaded November file matched October byte-for-byte. Exclude it and subsequent periods across that gap. The script checks the digests and posting dates. The baseline uses Git to read the two original domain modules at c279e1f. That commit must be available locally.

```powershell
$dir = Join-Path $env:TEMP 'lifeos-tools/ok-fy2017'
foreach ($period in 12,201609,201610) {
  $source = if ($period -eq 12) { $file } else { $dir }
  node scripts/web/public-accuracy.mjs $source $period --baseline
  node scripts/web/public-accuracy.mjs $source $period
}
```

### Longer history and description prefix follow-up

The earlier experiments above describe their original commits. Use `--previous` to reproduce 5ecdc16 (the four-week blend), `--baseline` for c279e1f and no flag for the current candidate. The same benchmark harness, rows and cohort definitions apply to each arm. The model code was frozen at 4895c28 before evaluating April, May and June 2017. All five previously scored months became development data.

The latest forecast averages two same-weekday estimates based on the most recent four weeks and all eight weeks. Each estimate blends 75% median and 25% mean. A single final integer division preserves minor units. Each half needs at least 12 posted income or expense entries across at least three weeks. Missing older coverage falls back to four weeks. Sparse recent history withholds the forecast. The browser suite covers a 56-day query over the 2,000-row cap falling back to a fresh 28-day query. Incomplete pages or duplicate IDs do not qualify.

The new classification fallback only runs when the local statistical model would abstain. Two complete opening words must match multiple distinct saved descriptions with a single active expense label. The words must contain at least six letters combined. Exact matches, references and explicit rules keep their priority. The user still has to confirm the suggestion.

| Test month | Purchases | Suggestions before → after | Correct before → after | Agency-weeks | Weekly WAPE before → after |
| --- | ---: | ---: | ---: | ---: | ---: |
| April 2017 | 5,449 | 3,311 → 3,341 | 3,265 → 3,295 | 152 | 43.92% → 41.92% |
| May 2017 | 5,952 | 3,458 → 3,494 | 3,419 → 3,455 | 148 | 41.68% → 40.60% |
| June 2017 | 7,070 | 4,247 → 4,276 | 4,160 → 4,188 | 164 | 46.09% → 45.61% |
| Pooled | 18,471 | 11,016 → 11,111 | 10,844 → 10,938 | 464 | 44.16% → 43.08% |

All 464 windows qualified for the longer history. Weekly absolute error fell 2.43% relative to the previous version. Daily WAPE moved from 73.51% to 70.85%. Suggestion coverage rose from 59.64% to 60.15%. Both precision figures round to 98.44%. The fallback added 94 correct and one incorrect suggestion. Coverage for previously unseen vendor strings rose from 23.36% to 24.34%. These are public institutional outflows with simulated saved examples. Household accuracy and performance on sparse records remain unverified. Do not compare these scores directly with earlier months as evidence of improvement.

Use the January through June files in the [FY2017 public catalog](https://catalog.data.gov/dataset/purchase-card-pcard-fiscal-year-2017). Preserve the published filename spelling of febuary. Only the continuous 2017 period is used. Its training data does not cross the gap in 2016.

```powershell
$dir = Join-Path $env:TEMP 'lifeos-tools/ok-fy2017'
foreach ($period in 201704,201705,201706) {
  node scripts/web/public-accuracy.mjs $dir $period --previous
  node scripts/web/public-accuracy.mjs $dir $period
}
```

An additional one-off check ran the bundled candidate functions in Chrome on the OnePlus through a temporary USB loopback server. The aggregate result objects matched Edge exactly in all three months. The test server and forwarding routes were removed. This did not replace the APK or validate native storage, speech or biometric recovery.
