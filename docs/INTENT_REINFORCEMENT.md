# Intent Reinforcement Engine in Lock It 0.4.0

Open **Intentions** from Overview or the main navigation. Create your own directives or add the five editable starters. Then write one rule using **When**, **I will**, and **Because**. Choose a small action you can start when the trigger occurs. Open **Schedule** and save **Enable intention and review reminders** when you want cues. Existing workspaces start with reminders off and an empty directive list.

## Features and setup

| Area | Status and setup |
| --- | --- |
| Directives and rules | Implemented. Pin active directives, link rules to tasks or directives, configure applicable days, and log outcomes through Quick check-in. Use self-report for routines and real-world events. A related habit is a text reference. |
| Reminder lifecycle | Implemented. The shared opportunity keeps the scheduled time, acknowledgment, snooze, dismissal, expiry, and user-reported result. Delivery attempts are journaled on the device. Quiet hours, focus, planned rest, cooldown, and caps can suppress delivery. Snoozing grants ten minutes and still respects quiet hours and the daily cap. |
| Reviews and coaching | Implemented. Morning, midday, evening, and weekly settings are adjustable. The evening review generates a next-day checklist. Weekly review records accepted, rejected, or modified adjustments. Apply changes from the relevant editor. Rules-based suggestions work offline. The optional Ollama request sends the current review answers only when you select its button. |
| Training | Implemented. Add or edit examples, assign a manageable action, and report completion, minimum action, skip, or recovery. Optional ratings capture perceived effort, anticipation, and exhaustion. Start a baseline or use the 2027 template and edit its dates. Six phases progress only when you approve. Default guidelines use a 14-day minimum, 80% adherence among eligible reports, and manageable reported effort and exhaustion. |
| Analytics | Implemented. Use preset or custom dates for rates, trends, frequently forgotten intentions, failure reasons, reminder effectiveness, and training activity. Percentages include sample sizes. Reporting coverage shows how often either outcome was known. Rates with zero valid observations show N/A. The heatmap uses the latest 90 days of the selected range. |
| External cues | Implemented. Download a printable HTML card or checklist and use your browser’s print command. Download PNG wallpapers and apply them in system settings. Set up iPhone cues manually in Reminders, Focus, Shortcuts, or Screen Time. Use the optional 14-step External Memory journey at your preferred pace. |
| Windows integration | Implemented with OS-dependent delivery. **Settings** controls launch at login and staying in the tray. **Intentions → Schedule** controls desktop cues, tray shortcuts, quiet mode, and the compact window. Clicking a toast opens the specific cue in Lock It, where its actions are available. For an older autostart registration, turn it off and back on once to register the new sign-in trigger. |
| Foreground and resume | Implemented with platform limits. Opt in from Schedule, then type the executable name in each matching rule on that device. Polling can miss very short app switches. Protected processes may withhold names. The resume trigger detects a long gap in observations from the running app. It can also recognize long Windows inactivity, and OS sleep stops cue delivery until the process can run again. |
| HarshyPi integration | Implemented in the repository. Check **Intentions, directives, training, and private reviews** in private sync settings on each device. Intentions remain local until the paired service advertises the new scope. The existing core scope works with the prior server. Select a preferred reminder device for Windows cue delivery when HarshyPi sync is enabled. A change to that designation can temporarily overlap while one device is offline. |

The compact window is movable, resizable, dismissible, and opened on demand. Windows startup, foreground matching, and toast behavior depend on the installed desktop runtime. Routine actions and iPhone cues depend on user setup. The installer retains the existing application ID. Quit Lock It, including its tray process, and run the new x64 NSIS installer to upgrade.

## Architecture and migration

- `src/domain/reinforcementModel.ts` owns the version 1 schema inside the existing workspace. `src/domain/reinforcement.ts` uses the workspace timezone, event history, focus sessions, and planned rest days. Stable occurrence IDs and a persisted delivery journal support deduplication after restart. Expired due windows are skipped after long offline periods, and missing reports stay unknown.
- `src/domain/reinforcementReview.ts` contains the offline coaching rules, journey, training thresholds, and behavioral metrics. Awareness uses known awareness reports. Execution uses known results after timely awareness. Adherence uses all known execution results. Coverage uses eligible opportunities. Accountability scoring reads its existing records.
- `src/app/workspace.ts` reconciles alongside the existing scheduler and saves atomically through the existing repository. `src/app/desktopIntentions.ts`, `src/services/native.ts`, and `src-tauri/src/main.rs` handle Windows integration. The compact window reads a bounded summary and leaves workspace writes and scheduling to the main window.
- `src-tauri/migrations/004_reinforcement.sql` adds a nullable, validated JSON column to the existing SQLite workspace row. Migration preserves workspace revisions and prior records. A missing field in an older database or JSON backup receives empty defaults. New backups include reinforcement data and exclude HarshyPi connection metadata and credentials. Importing a backup clears Windows reminder, tray, and foreground consent so you can choose them on that device.
- `src/domain/piState.ts`, `src/domain/piSync.ts`, `src/services/piSync.ts`, `src/components/PiSyncSettings.tsx`, `sync-server/server.py`, and the generated `sync-server/records-v1.json` extend the existing per-scope cursor, outbox, receipts, and conflict handling. Windows foreground configuration and local delivery state stay outside that projection. Supabase and social payloads keep their existing boundaries.
- `src/pages/Intentions.tsx` and the `src/components/Intent*.tsx` components own the new screens. Overview, Check-Ins, Analytics, Settings, navigation, and the existing CSS share these entry points and styles. Package metadata and the changelog carry version 0.4.0.

### File inventory

| Area | Added files | Updated files |
| --- | --- | --- |
| Workspace and behavior | `src/domain/reinforcement.ts`, `src/domain/reinforcementModel.ts`, `src/domain/reinforcementReview.ts`, `src-tauri/migrations/004_reinforcement.sql` | `src/domain/model.ts`, `src/domain/notifications.ts`, `src/app/workspace.ts`, `src/services/database.ts`, `src-tauri/src/database.rs` |
| User interface | `src/pages/Intentions.tsx`, `src/components/IntentAnalytics.tsx`, `IntentEditors.tsx`, `IntentExternal.tsx`, `IntentOverview.tsx`, `IntentReviews.tsx`, `IntentSchedule.tsx`, `IntentTraining.tsx`, `IntentWidget.tsx` | `src/app/App.tsx`, `src/main.tsx`, `src/styles.css`, `src/pages/Overview.tsx`, `CheckIns.tsx`, `Analytics.tsx`, `Settings.tsx` |
| Windows and packaging | `src/app/desktopIntentions.ts` | `src-tauri/src/main.rs`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`, `src-tauri/tauri.conf.json`, `src/services/native.ts`, `package.json`, `package-lock.json` |
| HarshyPi | | `src/domain/piState.ts`, `src/domain/piSync.ts`, `src/services/piSync.ts`, `src/components/PiSyncSettings.tsx`, `sync-server/server.py`, `sync-server/records-v1.json` |
| Tests | `src/tests/reinforcement.test.ts`, `e2e/intentions.spec.ts`, `tests/native/intentions-qa.conf.json`, `tests/native/intentions-smoke.mjs` | `e2e/pi-sync.spec.ts`, `sync-server/test_server.py`, and the Rust tests in `src-tauri/src/database.rs` |
| Documentation | `docs/INTENT_REINFORCEMENT.md` | `AGENTS.md`, `CHANGELOG.md`, `README.md`, `docs/DEVELOPMENT_HANDOFF.md`, `docs/PRIVACY.md`, `docs/SYNC_ARCHITECTURE.md` |

## Verification and remaining acceptance checks

Automated coverage lives in `src/tests/reinforcement.test.ts`, `e2e/intentions.spec.ts`, `sync-server/test_server.py`, and `src-tauri/src/database.rs`. It exercises deterministic clocks, missed windows, restart and snooze, DST, review triggers, outcomes and unknowns, training approval and pause, offline editing, backup restore, private sync and conflict behavior, and a version-3 SQLite migration.

Verified December 12, 2026. Type checking and lint passed. The run passed 55 Vitest tests, 12 Edge Playwright flows, 9 local HarshyPi service tests, and 4 Windows Rust tests. Isolated Windows QA verified the launch argument, SQLite, tray preference, compact window, and routing from the compact window to Quick check-in. Windows accepted a toast with a saved intention cue target from the QA NSIS installation and recorded it in notification history. The production frontend and NSIS builds produced `src-tauri/target/release/bundle/nsis/Lock It_0.4.0_x64-setup.exe`. The installer reports product and file version 0.4.0. SHA-256 `216D30780E0256AF10775FF7F02477824E425D1F4D09EA486F014644C2A003AC`.

Run the Windows smoke test from the repository root with the supported desktop toolchain. It opens the separately named QA executable and uses a QA-only app identity with synthetic local records.

```powershell
npm.cmd run build
npm.cmd run tauri build -- --no-bundle --config tests/native/intentions-qa.conf.json
node tests/native/intentions-smoke.mjs
```

For the notification check, run `npm.cmd run tauri bundle -- --bundles nsis --config tests/native/intentions-qa.conf.json`, install the **Lock It Intentions QA** package, and run `node tests/native/intentions-smoke.mjs --installed`.

Use a separate Windows QA identity and synthetic workspace to verify real sign-in, sleep/wake, Action Center activation, foreground matching, and changes to the primary reminder device across two machines. HarshyPi activation requires approval and a matching private service rollout. Recommended follow-up work is to complete that acceptance run and add stronger interactive toast actions if the target Windows configuration supports them.
