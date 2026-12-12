# Verified source register
Checked 24 November 2026 using official documentation/search results. These are published terms, not verified account entitlements or a runtime compatibility test. Recheck at each service activation; regional signup, card verification, quota and pricing can change.

| ID | Official source | What it supports |
|---|---|---|
| S1 | [Expo SDK reference](https://docs.expo.dev/versions/latest/) | Current SDK/React/RN/RNW/Node pairing; install compatible packages |
| S2 | [Supabase pricing](https://supabase.com/pricing) and [project pausing](https://supabase.com/docs/guides/platform/free-project-pausing) | Free DB/egress/project allowances, inactivity risk, backup exclusion |
| S3 | [Cloudflare Pages limits](https://developers.cloudflare.com/pages/platform/limits/) | Free builds, concurrency, timeout and asset limits |
| S4 | [Render free services](https://render.com/docs/free) | Idle sleep, cold start, instance hours, ephemeral filesystem and production caveat |
| S5 | [Expo pricing](https://expo.dev/pricing) | Free build allowance and low-priority queue |
| S6 | [Supabase SMTP](https://supabase.com/docs/guides/auth/auth-smtp) | Team-address restriction, low default mail rate and no delivery SLA |
| S7 | [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security) | Ownership policies and safe view/function considerations |
| S8 | [Supabase database functions](https://supabase.com/docs/guides/database/functions) | Function privileges, invoker/definer handling and SQL RPC |
| S9 | [Supabase JWTs](https://supabase.com/docs/guides/auth/jwts) | Token verification model and claims |
| S10 | [Expo SecureStore](https://docs.expo.dev/versions/latest/sdk/securestore/) | Native support and storage failure/large payload caveat |
| S11 | [Expo SQLite](https://docs.expo.dev/versions/latest/sdk/sqlite/) | Persistent native DB; additional web WASM/header requirements |
| S12 | [Expo local builds](https://docs.expo.dev/build-reference/local-builds/) | Local build platform limits, including Windows caveat |
| S13 | [Supabase Cron](https://supabase.com/docs/guides/cron) and [scheduled functions](https://supabase.com/docs/guides/functions/schedule-functions) | SQL/HTTP jobs, pg_net and secret exposure considerations |
| S14 | [Backblaze B2 pricing](https://www.backblaze.com/cloud-storage/pricing) and [API pricing](https://www.backblaze.com/cloud-storage/transaction-pricing) | Storage/egress and request-class terms |
| S15 | [Backblaze data caps](https://www.backblaze.com/docs/en/cloud-storage-data-caps-and-alerts) and [manage caps](https://www.backblaze.com/docs/cloud-storage-create-and-manage-caps-and-alerts) | Daily charge caps, limits and delayed changes |
| S16 | [Backblaze official help](https://help.backblaze.com/hc/en-us) | Published no-billing-method getting-started statement; actual signup still unverified |
| S17 | [R2 pricing](https://developers.cloudflare.com/r2/pricing/) and [getting started](https://developers.cloudflare.com/r2/get-started/) | Free standard allowance, egress and subscription checkout |
| S18 | [Cloudflare billing FAQ](https://developers.cloudflare.com/billing/understand/faq/) and [billing policy](https://developers.cloudflare.com/billing/understand/billing-policy/) | Usage billing and limits are not absolute invoice guarantees |

## Evidence boundaries
Confirmed from documentation: Expo pairing, provider published quotas/caveats, native/web storage constraints and Supabase authorization primitives.
Not verified: actual user's service accounts/card requirements, private GitHub quota/permissions, installed package graph, physical phone compatibility, provider upload constraint/version behavior, operational recovery delivery, chosen cryptography.
Architecture decisions such as INR-only, sessionStorage, single-row transfers, 1 GiB app quota and five-minute polling are LifeOS design choices, not provider requirements.

