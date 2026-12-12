# LifeOS Android regression checklist

Use the OnePlus 13R and the consolidated follow-up APK after the production migration 010 checks pass. Record the build ID and confirm it matches the follow-up submission. The [earlier EAS preview](https://expo.dev/accounts/mandava_saak/projects/lifeos/builds/fb2f102a-af5f-4673-9bb1-709a99c9f13a) is available for baseline results only when it finishes.

## Installation and evidence

- Record the build ID, APK filename, app version and version code, Android and OxygenOS versions, and test time.
- When EAS reports `finished`, download the APK. Keep the existing app installed. If Android rejects the update for a signature or version mismatch, record the error and stop the installation.
- Use the Android installer or run the following from PowerShell after authorizing the device for USB debugging. Replace the file path with the actual download.

```powershell
Set-Location C:\Projects\LifeOS
$adb = '.\platform-tools\adb.exe'
& $adb devices -l
& $adb install -r 'C:\path\to\LifeOS-preview.apk'
& $adb shell dumpsys package com.lifeos.personal | Select-String 'versionName=|versionCode='
```

## Checks the agent can run locally

- Client type checks, finance and auth tests, synthetic classification and forecast evaluation, and Expo exports.
- Isolated PostgreSQL migrations, RLS, RPC permissions, ownership, revision and replay tests, plus the migration 010 upgrade and preservation checks.
- APK/build metadata when the Expo API is reachable. SecureStore, Android file picker, keyboard, system back, and installed app stability require the device.

## Physical checks

Enter `Pass`, `Fail`, or `Blocked` in the Actual column. Use a test account and synthetic records for writes. If you only have access to the production owner account, run the read-only checks first and leave write checks pending unless you choose to add clearly labeled test records. Preserve existing financial records.

Run these release checks first, in order:

1. **Upgrade and restart.** Install over the old app. Verify sign-in, Home and Finance, existing balances and history, then force close and verify session restoration. Capture a sanitized crash trace if startup fails.
2. **Money integrity and retries.** On isolated data, post income, expense and transfer, then edit and void. Check balances and audit. Interrupt a write once and retry it after reconnecting. Verify only one record was posted.
3. **Recurrence and tags.** Pause and resume a schedule and post one due occurrence twice. Verify one posted transaction. Confirm a previously tagged transaction retains its tags while details load, then edit and reload them. The February day-31 case is covered by the migration test and can be repeated with an isolated month-end fixture.
4. **Native storage and export.** Verify the classifier mapping survives a restart, suggestions require a choice, and Android CSV save and cancellation work. Confirm an empty forecast or failed request has a usable state.

Complete the remaining screen and navigation checks after these pass. Stop and record any P0 or P1 failure before marking the release validated.

| Area | Action | Expected outcome | Actual |
|---|---|---|---|
| Upgrade and startup | Install over the old APK, launch from the icon, and open Home and Finance. | Existing app data and hosted records are visible. Screens open without process exit or repeated navigation. | |
| Login and recovery | Try an incorrect password, then a valid login. Open recovery in a test account if available. | Invalid login gives a readable error. Valid login opens Home once. Supported recovery callback returns to LifeOS. | |
| Session and lifecycle | Background and resume, swipe the app away and reopen, then sign out and sign back in. | The session restores after restart. Sign-out gates private routes. Home and Finance refresh without exposing previous-owner state. | |
| Accounts and categories | Inspect balances, add a bank/cash/wallet test account, add expense and income categories, rename items, try duplicate names and archive a nonzero account or used category. | Each valid change appears once. Duplicate category and invalid archive are rejected. Archived records remain in history. | |
| Income, expense, transfer | With isolated test data, start both accounts at ₹0. Post ₹100 income to Account A, ₹12.34 expense from A and ₹20 transfer A to B. | A is ₹67.66, B is ₹20.00 and total is ₹87.66. The transfer does not add income or spending. | |
| Edit, void and tags | Edit the test expense to ₹12.35, add a tag, reload details, then void it with a test reason. | The amount, tag and revision persist. Voiding returns the total to ₹100.00 and keeps the audit history. | |
| History | Search the synthetic note, select account/category/tag, sort by amount and date, and move between pages if enough rows exist. | Each filter reports matching rows, including either side of a transfer for an account filter. Paging retains the filters. | |
| Budgets and analytics | Set an overall and category budget on isolated data, then review custom periods and monthly spending. | Budget progress follows posted expenses. Edited dates have clear start and exclusive end. Transfer and void rows do not change spending totals. | |
| Recurring schedules | Create an isolated due expense for ₹2, pause/resume and try posting that occurrence twice. | The schedule saves, only one transaction posts for the due date and the next due date advances. The month-end anchor is preserved by migration 010. | |
| Savings goals | Add a ₹40 goal and a ₹10 allocation, then reopen details. | Progress is 25%. The allocation does not create an expense or change the account balance. | |
| Classifier | Save a synthetic merchant mapping for `QA Metro`, restart, try a matching note, decline or accept its suggestion, and try an unfamiliar note. | Mapping survives on Android, selection requires confirmation or a manual category, and unfamiliar text can abstain. | |
| Forecast | Check the current status and coverage, or run with an isolated 28-day fixture if available. | Sparse history produces an explanation. Available results show seven dated estimates and historical variability. | |
| CSV | Load a range, filter one account, export to a private test folder, open the file, then cancel a second export. | The file opens with the right dates, amounts and statuses. Cancelling creates no file. A text cell beginning with `=` stays plain text. | |
| Connection loss | On an isolated write fixture, use airplane mode or temporarily drop Wi-Fi, then restore and retry the same operation once. | A stalled request surfaces a recovery message. Replaying the same request in the newer source creates at most one record. Avoid re-entering an uncertain transaction after a process restart until you check history. | |
| Layout and navigation | Use system Back, keyboard open/close, Android gesture navigation, large font size, and background/resume while opening reports and details. | Title and buttons stay clear of system bars. Forms scroll, keyboard dismissal works, and back returns to the expected screen. | |

## Reporting a fault

- **P0** app repeatedly exits, private data crosses accounts, or records disappear. **P1** an essential feature fails or totals are wrong. **P2** a minor usability defect. **P3** an optional improvement.
- Save the build ID, Android/OxygenOS version, time, screen, shortest reproduction steps, expected and actual results, and whether a restart changes the outcome. Use synthetic notes when possible.
- Capture app-process logs while LifeOS is open. If it exits, inspect the crash buffer through a package filter. Review output locally and remove email addresses, tokens, balances, names and free-text descriptions before sharing. Keep any full logs on your machine.

```powershell
Set-Location C:\Projects\LifeOS
$adb = '.\platform-tools\adb.exe'
$lifeosPid = ([string](& $adb shell pidof -s com.lifeos.personal)).Trim()
if ($lifeosPid -match '^\d+$') { & $adb logcat --pid=$lifeosPid -d -v threadtime }
& $adb logcat -d -b crash -v threadtime | Select-String -Pattern 'com\.lifeos\.personal' -Context 4,25
```

Keep the phase open until the tested APK includes the required critical fixes and passes the installed-device checks.
