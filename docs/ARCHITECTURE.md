# Architecture

Lock It is a Tauri 2 desktop app with a React and Vite frontend. React Router controls navigation. Zustand serializes workspace mutations and publishes a new snapshot only after storage accepts it. Zod validates editor input, backup files, AI responses, and online data at application boundaries.

| Area | Responsibility |
| --- | --- |
| `src/app/` | Application shell, workspace state, schedule reconciliation |
| `src/domain/` | Tasks, calendar conversion, check-ins, scoring, focus sessions, analysis |
| `src/pages/`, `src/components/` | Accessible route screens, editors, charts and dialogs |
| `src/services/` | Browser and SQLite repositories, native notifications, coaching and online integration |
| `src-tauri/` | SQLite transactions, secure Ollama transport, tray, autostart, Windows toast routing and installer configuration |
| `supabase/` | PostgreSQL migrations, Auth-backed RPCs, Realtime tables and test harness |
| `src/tests/`, `e2e/` | Domain, database and browser acceptance tests |

The calendar, score and scheduling modules consume data and timestamps. Focus uses persisted start and resume timestamps. Browser preview and desktop use the same core and schema. A future client can use the same data contracts and scoring fixtures. The preview stores data in IndexedDB and supports accountless use. Personal and demo workspaces have separate persisted partitions. The demonstration clock is fixed at 1:20 PM.

The optional online client authenticates with Supabase and holds the session in memory. It subscribes to inbox and task changes and also polls for permitted social summaries. The durable task outbox uses mutation IDs and known remote versions. Conflicting edits surface in Friends with options to keep either version or keep both. Goal reports have a separate outbox and record server receipt time independently from the user-reported time.

## v0.2 desktop lifecycle

The desktop process uses Tauri's single-instance guard and starts a native 15-second heartbeat. The webview also reconciles on its own timer, focus, and visibility changes. The scheduler records an observation in SQLite at least once per minute while it can run, and when a check is first served or its score changes. This marker and persisted occurrence IDs identify downtime without relying on an internet connection. The desktop webview holds a scoped Web Lock to reduce background throttling. Closing to the tray keeps the process alive. A closed process or a sleeping computer reconciles when activity resumes.

Notifications use bounded internal routes and are dispatched after the SQLite revision is saved. Windows uses the installer-registered AppUserModelID for native toasts. Large resume batches remain in the app, with at most two native notices per reconciliation. Global quick-add is registered through a native command after the user enables it.

The additive SQLite migration stores the heartbeat and opt-in coaching observations alongside existing records. The [canonical sync design](SYNCHRONIZATION.md) covers the new private plan manifest and the staged path to multi-device accountability.

## Current personal synchronization and Intentions

`src/app/workspace.ts` serializes the mutation and reconciliation boundary. `src/services/database.ts` selects IndexedDB or Tauri SQLite commands. Native saves check the revision and commit in one transaction. Migration 003 persists Pi state, outbox, conflicts and cursors. Migration 004 adds Intentions data. Old backups receive empty defaults.

`src/domain/piState.ts` and `piSync.ts` own wire validation and projections. `src/services/piSync.ts` owns retry, enrollment and exchange scheduling. `src-tauri/src/pi_sync.rs` owns HTTPS and Credential Manager. HarshyPi runs an independent Python service and a dedicated SQLite journal. Automatic enrollment uses a private Tailscale Unix socket. Supabase social data is separate. Its optional personal task sync and HarshyPi are mutually exclusive. The Supabase manifest foundation has a dormant desktop publisher.

`reinforcementModel.ts`, `reinforcement.ts` and `reinforcementReview.ts` keep cue lifecycle, outcomes and training independent of the accountability score. Device consent, foreground settings and delivery journals stay local. Private Intentions sync is opt-in and requires a matching server capability.

See the [shared contracts](CONTRACTS.md), [ownership matrix](MULTI_AGENT_WORKFLOW.md), and [project state](PROJECT_STATE.md).
