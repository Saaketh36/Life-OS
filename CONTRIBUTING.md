# Contribution rules
This is a solo-owned private project. Work within the current milestone and keep unrelated changes separate.

1. Read PROJECT_CONTEXT and the relevant contract before editing.
2. State the bounded outcome, then implement a vertical slice with the smallest necessary dependencies.
3. Keep domain rules independent of React/provider SDKs; centralize critical financial enforcement in SQL.
4. Use strict types, explicit errors and small modules. Avoid speculative interfaces and unused folders.
5. Do not commit environment secrets, personal fixtures, APK signing keys or backups.
6. Use one Supabase migration history; no unrecorded production dashboard changes.
7. Run relevant checks and record exact outcomes. “Not run” is preferable to a false pass.
8. Update context/contracts/change log when behavior or decisions change.
9. Use scoped commits such as docs: define finance contracts or feat(finance): add atomic expense command.
10. Do not activate billing, materially change architecture or expand user-facing scope without the owner's approval.

Future commands must be documented after their package scripts exist. No npm test/build command is claimed to work in this documentation-only folder.

