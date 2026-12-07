# Lock It desktop development report

Historical v0.1 snapshot. The Windows build blocker below was resolved in the later Developer PowerShell build. See the [current v0.2 report](V0.2_REPORT.md).

## Release status

Lock It has a working personal workspace in the browser preview. The repository includes a Windows-first Tauri application and an optional Supabase backend. A Windows installer and live integrations still need acceptance testing.

## Implemented

- Daily and weekly task planner with templates, recurrence, filters, keyboard and drag ordering, and date changes.
- Morning planning, locked scoring snapshots, rest days, check-in schedules, structured replies, clarification, recovery actions, and a score history with historical excusals.
- Dashboard, daily and weekly reports, timeframe filters, trend charts, activity heatmap, and session history.
- Task-linked countdown and stopwatch, Pomodoro timer, break prompts, private meal, hydration, sleep, and workout entries.
- Offline rules coach, seven tones, five intensity levels, and optional Ollama configuration, including model detection and fallback.
- Optional social schema and workflows for accounts, friend acceptance, blocking and permission revocation, invitations, shared goal results, and idempotent task synchronization. Task conflicts can be resolved by keeping either version or both.
- Separate personal and demo storage, JSON export and restore, spreadsheet-friendly CSV exports, desktop tray and launch-at-login wiring.

## Structure and setup

The React routes are in `src/pages/` and the shell is in `src/app/`. The reusable calendar, scheduling, planning and score logic lives in `src/domain/`, and the storage and network adapters live in `src/services/`. `src-tauri/` contains the native host and SQLite migration. `supabase/` contains the optional PostgreSQL migration and role fixtures.

| Command | Purpose |
| --- | --- |
| `npm.cmd ci` | Restore locked frontend dependencies |
| `npm.cmd run dev` | Open the browser preview at http://127.0.0.1:1420/ |
| `npm.cmd run tauri dev` | Launch the desktop app on a supported Windows build machine |
| `npm.cmd run check` | Type checking and ESLint |
| `npm.cmd test` | Vitest, including PostgreSQL permission tests |
| `npx.cmd playwright install chromium` | Install the default UI test browser |
| `npm.cmd run test:e2e` | Playwright acceptance tests |
| `npm.cmd run build` | Production frontend bundle |
| `npm.cmd run tauri build -- --bundles nsis` | Build an NSIS installer with MSVC, a Windows SDK and WebView2 available |

Install a current Node LTS release, stable Rust with the Windows MSVC target, the Visual Studio C++ build tools with a Windows SDK, and WebView2. See [Tauri Windows prerequisites](https://v2.tauri.app/start/prerequisites/) and [Windows installers](https://v2.tauri.app/distribute/windows-installer/).

## Providers and optional backend

The app starts with the built-in rules coach. The [AI guide](AI_ENGINE.md) covers loopback Ollama, model setup, and the authenticated HTTPS option. The [database guide](DATABASE.md) covers the Supabase migration, publishable-key setup, and a two-account smoke test. The [privacy guide](PRIVACY.md) describes local storage, explicit sharing, credential handling, and backups.

## Verification and limits

- Strict TypeScript, ESLint, and the production frontend build passed. All 30 Vitest tests and four Playwright tests passed. The browser tests ran in Edge, including offline task planning, keyboard navigation, persistence after reload, and a CSV download. Rust sources passed `cargo fmt --check`.

- The Windows build got through the production frontend build and dependency resolution, then stopped because the MSVC linker `link.exe` was unavailable. An installer was not produced. Native SQLite IPC, WinRT notification activation, autostart and system tray behavior still need an installed-app smoke test.
- The SQLite migration was exercised using Node's SQLite binding. PostgreSQL workflows ran locally under simulated Supabase roles. Hosted Auth, Realtime transport, and online end-to-end synchronization require a configured project. No external services were changed.
- Ollama request validation, timeout, cancellation boundaries, and fallback are covered with controlled responses. A live model was not configured or tested.
- Task records have optional cross-device sync. Locked plans, scores, scheduled check-in state, responses, and wellness remain device-local. Online alerts appear in the in-app inbox. A powered-off or closed desktop cannot deliver local reminders. Social consent and goal notifications should be checked against a real two-user account flow before distribution.
- The native store uses versioned entity records with validated JSON details. Strong activity recommendations require enough finalized days and recorded commitments. Online session credentials are in-memory for this first version.

## Recommended next phase

Build and install the Windows package on a machine with MSVC and the Windows SDK. Exercise notifications with real sleep, restart and activation, then smoke-test a live Ollama model and two separate accounts on a test Supabase project before distributing the installer.
