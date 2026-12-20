# LifeOS V1 working instructions

## Live progress

For every session executing the Master Autonomous V1 Completion Directive, read LIVE_PROGRESS.md beside PROGRESS.md, PROJECT_CONTEXT.md, ROADMAP.md and relevant module docs. Reconcile the tracker with the checkout before resuming work.

- Update the root LIVE_PROGRESS.md current phase, task and status before starting significant implementation.
- Immediately record each notable result, including implemented features, confirmed fixes, tests, design decisions, phase changes and new or cleared blockers. Do this during execution, without waiting for a session summary.
- Refresh the last updated time on every change. Use Asia/Kolkata timestamps with the date and IST label for recent completions. Use the observation time for a newly verified result. Never backdate guesses.
- Keep the complete phase checklist, latest results, recent milestones, next tasks, blockers and required owner actions concise and current. Distinguish local evidence from hosted and device acceptance. Check a phase only when its acceptance criteria are met. Never invent percentages or test outcomes.
- Keep PROGRESS.md separate for technical details, reproduction steps and recovery. Keep secrets, personal data and private logs out of both files.
- Use plain Markdown. No tracking service, dashboard, dependency or automation is needed. Keep existing safety and approval gates in effect.
## Git checkpoints

- Work on staging. After every major implementation, fix or milestone, update the progress notes, run relevant checks, review the diff and commit the related code, tests and docs together. Push staging to origin and verify the remote commit before reporting completion.
- Exclude secrets, private data, backups, build outputs and unrelated edits. If a check or push fails, report the issue and what remains local. Never force-push. Keep main for approved releases.
