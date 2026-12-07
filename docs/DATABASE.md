# Storage and optional Supabase setup

The [HarshyPi sync guide](SYNC_ARCHITECTURE.md) describes the personal provider and the separate SQLite database on the Pi. Local migration 003 saves its delivery queue and cursors atomically with workspace records.

## Local

The desktop database is `lock-it.sqlite3` in Tauri's application data directory. On Windows the application identifier is `com.lockit.accountability`. The native repository enables foreign keys, WAL, a busy timeout, and SQLite migration versioning. A revision check protects each atomic write against concurrent stale readers. Migration 002 adds the scheduler observation timestamp and optional structured coach memory to the workspace header. Existing task, score, focus, and journal records remain in their original tables.

The browser preview uses IndexedDB with independent local and demo keys. Use Settings to export JSON, export task and score CSVs, or restore a JSON backup after confirmation. Keep JSON backups private. They contain responses and journal notes. Restoring creates a local workspace copy, with online account bindings and delivery queues excluded.

## Optional online workspace

1. Use a dedicated development Supabase project. Review both migrations in `supabase/migrations/`.
2. Apply the migrations in filename order to that approved project using the Supabase CLI or SQL editor. Enable Auth and Realtime for the development project.
3. Set `VITE_SUPABASE_URL` to the project's HTTPS URL and `VITE_SUPABASE_PUBLISHABLE_KEY` to its publishable key in `.env.local`.
4. Restart Vite or rebuild the desktop app so Vite includes the environment values. Open the personal workspace, then Friends. Create or sign in to an account and set a public username.
5. For automated acceptance, provision two disposable, confirmed password sign-in accounts. Set the test variables below and run `node --env-file=.env.social-test.local scripts/social-smoke.mjs`. Use two browser profiles or devices to manually verify client sync conflict resolution before evaluating cross-device behavior for daily use.

```dotenv
LOCK_IT_DEV_SUPABASE_URL=
LOCK_IT_DEV_SUPABASE_PUBLISHABLE_KEY=
LOCK_IT_DEV_A_EMAIL=
LOCK_IT_DEV_A_PASSWORD=
LOCK_IT_DEV_B_EMAIL=
LOCK_IT_DEV_B_PASSWORD=
LOCK_IT_DEV_WRITE_FIXTURES=1
```

The smoke runner uses the publishable key and normal Auth sessions. It creates synthetic records in the dedicated test project and exercises friendship, Realtime inbox delivery, disclosures and revocations, shared-goal retry, and cross-account task isolation. Local SQL tests use PGlite with simulated roles. The [daily plan manifest foundation](SYNCHRONIZATION.md) is independent of existing task sync.

References: [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security), [Realtime Postgres Changes](https://supabase.com/docs/guides/realtime/postgres-changes), and [Supabase database migrations](https://supabase.com/docs/guides/deployment/database-migrations).
