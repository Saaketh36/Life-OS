# Screen inventory and navigation
Screen IDs are stable design references, not a mandate to create a separate file for every state. Route filenames are implementation choices within Expo Router.

## Shared state/accessibility contract
Every screen inherits these requirements unless its row gives a stricter variant:
- L: skeleton for bounded initial fetch, accessible loading label; keep previous data only with freshness indicator.
- E: explain absence and offer the screen's primary action; empty is never substituted for a failed request.
- X: friendly inline error with retry, preserve form input, field-level validation; expired session routes to login without discarding a pending operation.
- A: 48-pixel targets, TalkBack names/order, keyboard navigation and focus, 200% text scaling, non-color status and contrast from DESIGN_SYSTEM.
In the tables, L/E/X cells specify the relevant variants for each screen. These requirements apply to both platforms.

## Authentication and shell
| ID / purpose | Mobile layout, action and navigation | Desktop adaptation | L / E / X and accessibility detail |
|---|---|---|---|
| A01 Splash/restore | Wordmark, quiet progress; resolve session before protected routes | Centered neutral shell | L bounded wait; E no session → login; X retry/re-login, no endless spinner; announce restoration |
| A02 Login | Brand/tagline, email, password, show toggle, Sign in, Forgot password | Max 420px centered form | L disable repeat submit; E blank editable form; X generic credentials message; labels/autofill |
| A03 Recovery request | Email + Send recovery link; back to login | Same narrow form | L sending; E explanatory prompt; X rate-limit retry time; generic success protects account enumeration |
| A04 Recovery callback/reset | Validate callback, new password/confirmation, Save | Same, clear token URL after exchange | L link validation; E missing link guidance; X expired/used/wrong origin; password rules announced |
| A05 Session/auth failure | Explanation, Retry or Sign in | Inline route guard state | L retry progress; E not applicable; X preserves navigation intent only for allowlisted internal routes |
| S00 App shell | Header, scrollable content, safe-area bottom tabs and Quick Add sheet | Collapsible sidebar + topbar | L stable navigation; E available routes only; X global connectivity banner without blocking local queue |

## Dashboard
| ID / purpose | Mobile layout and primary action | Desktop adaptation/navigation | L / E / X and A specifics |
|---|---|---|---|
| D01 Home | Greeting/date, balance/visibility, expense/budget pair, next reminders, module status, activity; Quick Add | 8-column main + 4-column reminders; cards link to module detail | L per-card skeleton; E create first account; X stale badge/retry per module; masked accessible balance |
| D02 Notifications | In-app reminders grouped by due date; open the owning module; mark read/dismiss only if the reminder contract permits | List + detail pane | L rows; E “You're up to date”; X retry; deleted resource explains absence; lock-screen content remains generic |
| D03 Activity | Date-grouped events, module filter; open source record | Filter bar + timeline | L rows; E no activity; X per-page retry; event verbs readable |
| D04 Widgets (P2) | Enable/order controls; Save/Reset | Two-column widget chooser | L preferences; E restore default; X keep unsaved order; keyboard move-up/down alternatives |

## Finance
| ID / purpose | Mobile layout and primary action | Desktop adaptation/navigation | L / E / X and A specifics |
|---|---|---|---|
| F01 Overview | Total, horizontal accounts, income/expense, chart, budgets, recent list; Add transaction | Main chart + accounts/budget rail; transaction table below | L cards; E create account; X preserve last fetch label; chart table toggle |
| F02 Add transaction | Focused amount, expense/income/transfer segment, account/category or destination, date/time, optional note/tags, Save | Max 640px panel/modal; keyboard submit | L account options; E create required account/category; X preserve values; numeric keypad and visible currency |
| F03 Edit transaction | Prefilled F02, revision warning, Save changes | Detail edit panel | L source; E missing/voided record; X revision conflict shows latest and reapply path, never blind overwrite |
| F04 History | Search, filter chips, date/kind/account/category/tag, sort, list | Persistent filter bar, paginated table | L next page; E distinguish no records/no filter match; X retain filters; accessible column headings |
| F05 Transaction detail | Amount/type/status, account(s), category, date, note/tags, audit; Edit/Void | Side panel from history | L record; E unavailable; X retry; void confirmation includes effect and reason |
| F06 Accounts | Account cards/list, Add, archive via detail | Cards plus balances table | L balances; E create first; X no fake zero; announce archived |
| F07 Account editor/detail | Name/type/opening date/amount; save/archive; related history | Narrow form + related history | L edit data; E new account form; X immutable-opening explanation; confirmed archive |
| F08 Categories/tags | Type tabs, list, add/rename/archive category, delete tag | Two-panel editor | L labels; E create label; X duplicate/kind-in-use; no drag-only management |
| F09 Budgets | Month selector, overall and category progress, Add/Edit | Progress summary + editable list | L amounts; E “Set your first budget”; X retry; text amount/percent, overflow above 100% |
| F10 Budget editor | Month, overall/category, limit, Save/Delete | Modal/narrow form | L existing; E blank; X duplicate scope and validation; currency label |
| F11 Subscriptions | Due-date list, amount, linked recurrence badge, reminder lead; Add | Sortable list and next-due panel | L rows; E add subscription; X retry; reminder is informational and does not post a charge |
| F12 Subscription editor | Name, cost, cadence, next date, reminder lead; Save/archive | Form + plain-language summary | L current; E new form; X invalid date; disclose that due-date reminders do not cause automatic posting |
| F13 Reports | Month/year, income/expense/net saving, categories, chart/table | Wider comparison chart and exact table | L aggregates; E no data; X unavailable vs zero; currency/period/timezone always shown |
| F14 Recurring rules | Definition list and form: type/account/category/amount/cadence/timezone; Save/pause | List + configuration pane | L definitions; E create; X invalid schedule; due-date reminders are informational; posting remains manual |

## Phase 4 Smart Reminders & Insights — inline controls; no dedicated Automation tab
| ID / purpose | Mobile layout and primary action | Desktop adaptation/navigation | L / E / X and A specifics |
|---|---|---|---|
| R01 Dashboard reminder center | Upcoming Finance/Vault reminder summaries, due date and owning-module link; no sensitive Vault title | Central list with module-owned detail links | L per-module; E “You're up to date”; X source stale/unavailable labeled; no background timing promise |
| R02 Finance reminder controls | Budget thresholds, recurring-payment lead, savings milestone and low-balance preferences in relevant Finance screens | Inline settings beside each Finance feature | L saved settings; E defaults explained; X validation/retry; reminders never write transactions |
| R03 Vault expiry controls | Expiry/renewal lead settings in Vault details while unlocked | Privacy-safe expiry panel and controls | L metadata; E no expiry dates; X locked/metadata unavailable; never show decrypted names or details in notifications |
| R04 Reminder preferences | Enable/disable reminder types and optional notification permission | Settings > Notifications with generic preview | L capability check; E notifications unavailable; X permission denied with in-app Dashboard fallback; no reliable background guarantee |

## Vault
| ID / purpose | Mobile layout and primary action | Desktop adaptation/navigation | L / E / X and A specifics |
|---|---|---|---|
| V01 Overview | Accurate security label, storage bar, folders, recent files, expiry; Upload | Folder rail + file list + storage/expiry panel | L metadata; E add dummy file during testing; X metadata vs storage errors distinct; privacy hides titles |
| V02 Folder | Breadcrumb/title, file list, sort; Upload/Move | Table with selectable rows and detail pane | L rows; E empty folder; X retry; no drag-only move |
| V03 Upload | File picker, allowed type/size, title/folder/category/expiry/tags, progress; Upload/retry | Drop area plus accessible picker and metadata form | L upload progress; E choose file; X retain intent and explain rejected type/quota; cancel/retry accessible |
| V04 Document details | Metadata/status/expiry, Preview/Download/Edit/Delete | Side pane | L metadata; E missing/deleted; X expired URL can be refreshed; confirmations identify file privately |
| V05 Preview | Sandboxed image/PDF viewer, Back/Download | Large viewer + metadata rail | L bounded preview; E unsupported → download; X viewer fallback; no active content or third-party viewer upload |
| V06 Search | Title/folder/category/tag/expiry filters, results | Persistent filters + results table | L rows; E no matches; X retry; clear filters keyboard accessible |
| V07 Storage management | Used/reserved/quota, failed uploads, pending deletion, reconcile status | Detailed storage table | L usage; E no objects; X uncertain provider usage warning; progress text |
| V08 Metadata/folder editor | Rename/move/category/tags/expiry; Save | Dialog/detail pane | L current; E new folder form; X revision/duplicate name; folder deletion only if empty |

## Settings
| ID / purpose | Layout and primary action | Desktop adaptation | L / E / X and A specifics |
|---|---|---|---|
| P01 Profile | Name, reporting timezone, fixed INR label, Save | Narrow settings panel | L profile; E initial name; X revision/zone validation; timezone impact confirmation |
| P02 Appearance | Dark theme baseline, privacy/balance visibility, reduced-motion information | Same grouped controls | L preferences; E defaults; X persist failure; no promised unbuilt light theme |
| P03 Security | Session info, sign out, biometric toggle on supported Android, vault protection explanation | Web session policy; biometric unavailable | L capability; E no biometrics → OS setup guidance; X locked-out recovery; explicit accessible labels |
| P04 Notifications | In-app reminder preferences, optional OS notification permission only after platform verification, generic preview | In-app Dashboard remains central; platform capability status | L capability; E permission not asked/unavailable; X denied → in-app Dashboard fallback; no reliable background guarantee |
| P05 Synchronization | Last sync, pending/failed expense rows, Retry/detail | Online state and last fetch; no web outbox claim | L reconciliation; E all synchronized; X actionable per-entry error; announce pending count |
| P06 Backup/recovery | Last verified backup date, operator checklist and restore guidance | Same readable runbook link | L recorded status; E “No verified backup”; X report failed drill honestly; no decorative “Backed up” badge |
| P07 Settings index | Profile, appearance, security, notifications, sync, storage, backup, Sign out | Sidebar settings groups | L stable groups; E defaults; X unavailable features disabled with reason |

## Navigation flows
```mermaid
flowchart TD
  Start["Launch"] --> Session{"Valid session?"}
  Session -->|No| Login["Login or recovery"]
  Session -->|Yes| Home["Home"]
  Login --> Home
  Home --> Quick["Quick Add sheet"]
  Quick --> Form["Expense, income or transfer"]
  Form --> Save{"Save outcome"}
  Save -->|Acknowledged| Home
  Save -->|Unknown or offline Android| Pending["Pending expense state"]
  Save -->|Validation error| Form
```

```mermaid
flowchart TD
  Vault["Vault"] --> Pick["Pick and describe file"]
  Pick --> Reserve["Authorize and reserve quota"]
  Reserve --> Upload["Upload bytes"]
  Upload --> Verify{"Verify stored object"}
  Verify -->|Valid| Detail["Ready document details"]
  Verify -->|Invalid or interrupted| Retry["Recover or remove pending upload"]
  Detail --> Access["Authorize preview or download"]
```

## Layout acceptance
Verify mobile 360/412 logical pixels, tablet 800, laptop 1280/1440, and 200% text scale. No horizontal page scroll except intentionally scrollable tables/charts. Keyboard focus must never enter content behind a modal. All sample balances in wireframes are labeled synthetic. The complete implemented screen set grows by phase; Phase 1 does not generate all these routes.

