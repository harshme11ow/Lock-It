# Storage and optional Supabase setup

## Local

The desktop database is `lock-it.sqlite3` in Tauri's application data directory. On Windows the application identifier is `com.lockit.accountability`. The native repository enables foreign keys, WAL, a busy timeout, and SQLite migration versioning. A revision check protects each atomic write against concurrent stale readers. The current storage format has a workspace header and keyed entity records for tasks, plans, events, responses, recovery, scores, sessions, wellness, and outboxes. Record details are validated JSON payloads. The desktop datastore does not rely on a webview storage session.

The browser preview uses IndexedDB with independent local and demo keys. Use Settings to export JSON, export task and score CSVs, or restore a JSON backup after confirmation. Keep JSON backups private. They contain responses and journal notes. Restoring creates a local workspace copy, with online account bindings and delivery queues excluded.

## Optional online workspace

1. Use a dedicated Supabase project you control. Review `supabase/migrations/202612060001_lock_it.sql` before applying it.
2. Apply the migration in that approved project using Supabase CLI migrations or the project's SQL editor. The project's Auth and Realtime services should be enabled.
3. Set `VITE_SUPABASE_URL` to the project's HTTPS URL and `VITE_SUPABASE_PUBLISHABLE_KEY` to its publishable key in `.env.local`.
4. Restart Vite or rebuild the desktop app so Vite includes the environment values. Open the personal workspace, then Friends. Create or sign in to an account and set a public username.
5. For a two-account test, use separate browser profiles or devices, accept the friend request, and explicitly enable only the desired shares. Enable private task sync separately if needed.

Email confirmation uses the project's Auth email configuration. A live deployment should independently verify client sign-in, realtime routing, consent revocation, account removal, and reconnect behavior. Local SQL tests run the PostgreSQL migration in PGlite under simulated authenticated roles. The test harness should never be applied to a real project.

References: [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security), [Realtime Postgres Changes](https://supabase.com/docs/guides/realtime/postgres-changes), and [Supabase database migrations](https://supabase.com/docs/guides/deployment/database-migrations).
