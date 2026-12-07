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
