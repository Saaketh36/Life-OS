# Phase 4 — Smart Reminders & Insights

**Status:** Partial implementation (12 December 2026). Home evaluates budget thresholds, upcoming recurring expenses and savings milestones. Dismissals are owner-scoped on this device. SecureStore on Android and localStorage in the browser retain up to 20 SHA-256 fingerprints and timestamps for 30 days. The dismissed list only reconstructs currently applicable Finance alerts. Restore removes the fingerprint. History is local and does not sync between devices. Home uses user_preferences.notifications_enabled and the revision-guarded update_preferences RPC. Active balances at zero or below trigger an alert. Configurable thresholds and unusual spending remain open. Expiry details are visible inside the unlocked Vault.

## V1 behavior

Retain the following user-visible capabilities:

- Budget threshold alerts.
- Upcoming recurring payment reminders.
- Savings goal milestone alerts.
- Low balance alerts.
- Unusual spending insights only when they are reliable and explainable.
- Vault document expiry and renewal reminders.
- Privacy-preserving notifications.
- One central reminder view in the Smart Dashboard.
- Lightweight, extensible internal rule evaluation.

Put relevant controls in Finance, Vault, Dashboard and Settings. Finance owns budget, account, recurrence and goal facts. Vault owns expiry metadata and must not expose decrypted filenames or document contents outside an unlocked Vault. The Dashboard composes narrow read models; it does not copy source records or become a second write authority.

A reminder informs the user; it never posts a recurring transaction or otherwise mutates a financial ledger. User confirmation remains required for money-changing operations. Do not treat reminders as legal, financial or emergency notice guarantees.

## Delivery and privacy

The Dashboard's in-app reminder view is the central V1 surface. Generic notification text is the default; omit balances, transaction descriptions, document names and expiry details from lock-screen previews. Obtain notification permission only when the user enables delivery. Keep module data access owner-scoped and use existing Finance/Vault read APIs.

Do not promise reliable background scheduling until the exact Android and browser capabilities, operating-system behavior, Supabase plan limits, wake behavior and delivery semantics have been verified. Any optional OS notification delivery is best effort and must show its status honestly. A missed or delayed notification cannot invalidate the in-app source-of-truth state.

## Rule evaluation boundary

The internal evaluator should remain small and deterministic. Start with fixed first-party rule types and module-owned source facts. Define stable reminder identity/deduplication, timezone/date-only handling, stale-reminder suppression, enable/disable controls, safe retry behavior and privacy-safe projections before implementation. Do not add a new scheduler service or table unless a reviewed requirement demonstrates it is necessary. Any database change must use a new forward migration; deployed migrations 001–011 are immutable.

## Explicit V2 deferrals

- Dedicated Automation tab.
- Custom rule builder.
- Complex trigger-condition-action workflows.
- AND/OR condition chains.
- Advanced automation execution history.
- Cross-module configurable workflows.
- AI-powered automation.
- Arbitrary scripts, URLs or user-defined side effects.
- Automatic recurring payment posting.

Reintroduction requires a new scope decision and security, financial-integrity, cost and platform review.

## Acceptance gates before implementation

1. Map each reminder to its authoritative Finance/Vault source and define date/timezone semantics.
2. Define reliable unusual-spending thresholds from supported evidence; abstain when data is insufficient.
3. Define duplicate suppression and state transitions without introducing a second source of truth.
4. Demonstrate lock-screen privacy and Vault expiry confidentiality on Android and web.
5. Measure whether required capabilities are available at zero cost; make no background-delivery claim before runtime tests.
6. Test account changes, sign-out, stale data, clock changes, duplicate events, disabled rules and retry behavior.
7. Update API/schema docs and obtain targeted review before any new migration or external delivery path.

### 14 December · reporting date and private renewals

While Home is visible, check the profile-local date every 30 seconds and on foreground. A changed day triggers one refresh, including after the clock moves backwards. A timezone mismatch between the profile and the period response asks for a fresh read. Local checks do not poll the network when the date stays the same.

The unlocked Vault shows the next 30 days of expiry dates, then past dates, newest expired first. Use an entry's expiry field for a warranty or renewal date. The date is a device-local calendar day. Review opens the existing editor and requires an explicit save. The list is rebuilt from decrypted metadata and disappears on lock. No titles or expiry values go into Finance dismissal history or OS notifications. Background delivery remains unverified.
