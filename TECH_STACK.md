# Technology stack
Research checked 24 November 2026. Exact installed versions will be captured in Phase 1's lockfile. No dependency has been installed.

## Selected baseline
| Technology | Introduce | Purpose and trade-off |
|---|---|---|
| Expo + React Native + React Native Web + TypeScript strict mode | Phase 1 | Shared Android/web presentation and business logic; allow platform adapters |
| Expo Router | Phase 1 | File routes and deep links; use client/static-compatible features only |
| React Native StyleSheet | Phase 1 | Shared tokens without adding a styling framework |
| TanStack Query + Supabase JS | Phase 1 | Server state and authenticated managed-backend access |
| Expo SecureStore | Phase 1 | Native session persistence; no silent plaintext fallback |
| Expo Font + locally bundled Manrope | Phase 1 | Consistent typography without external font calls |
| Lucide React Native + React Native SVG | Phase 1 | Small outline icon set; later accessible charts |
| Expo LinearGradient | Phase 1 | Balance hero and selective accents |
| Supabase PostgreSQL/Auth/Data API | Incremental | One structured source of truth, RLS and atomic commands; Cron/worker scheduling is deferred V2 |
| Python/FastAPI/Pydantic/Uvicorn | V2 only if approved | Possible restricted workflow transport; not required for V1 Vault or reminders |
| Boto3 | Not selected for V1 | No alternate S3-compatible store is approved |
| Expo Document Picker / Local Authentication | Phase 3 Vault | Platform file selection and optional native app lock |
| Expo Notifications | Phase 4 capability gate | Optional privacy-preserving delivery only after Android/browser capability tests; no reliable background promise |
| Expo SQLite | Phase 6 | Durable native expense outbox; not universal offline sync |
| ESLint/TypeScript/Jest/React Native Testing Library | Phase 1 | Client static checks, rules and UI interactions |
| Playwright / Maestro | Phase 1 | Critical browser and installed Android paths |
| Pytest/Ruff | First Python service | Backend behavior and static checks |

Zustand, Reanimated, Gesture Handler and Haptics require an actual interaction/state need. SQLAlchemy requires custom server-side database access; initially FastAPI may call narrow Supabase APIs/RPCs instead. Docker/Supabase CLI are development tooling when local integration tests start; no container infrastructure in production by default.

## Compatibility baseline
The current Expo reference lists SDK 58 with React Native 0.88, React 19.3.0, React Native Web 0.21.0 and Node minimum 22.13.x. Start from the stable SDK 58 template only if its current registry and peer compatibility agree at implementation time. Use a supported Node LTS that meets the SDK minimum; record the exact selected release. Do not separately upgrade React or React Native beyond Expo's supported pairing. Install native libraries through `npx expo install`, run Expo Doctor and commit the lockfile. [S1](docs/requirements/SOURCES.md)

This is documentation-level compatibility review, not a successful build claim. Validate Router, Query, Supabase JS, Lucide, fonts and Jest against actual installed versions, then run Android and static-web exports before adding features. Do not install a Python/FastAPI worker for V1; select and validate it only if configurable V2 automation is separately authorized.

## Platform decisions
SecureStore is native-only and large payload writes may fail. Test real JWT/session sizes and explicit failure handling before login is accepted. Web uses sessionStorage with no “remember forever” toggle in V1; revisit persistence through an ADR if needed. SQLite web requires extra WASM/isolation setup, so browser offline durability is outside V1. [S10, S11](docs/requirements/SOURCES.md)

Local EAS builds are not officially supported on Windows. Prefer free EAS APK builds within quota or Android Studio/Gradle release builds on Windows; a WSL EAS route is an optional unsupported workaround, not the default. Back up the signing keystore securely. [S5, S12](docs/requirements/SOURCES.md)

## Deliberately omitted
No Next.js second frontend, CSS framework, Redux, generic workflow platform, Redis/Celery, vector store or AI package. No custom auth service or duplicate migration tool. No new serverless runtime merely to hide Render's limitations. If those limits later become unacceptable, review an architecture change rather than silently adding infrastructure.

