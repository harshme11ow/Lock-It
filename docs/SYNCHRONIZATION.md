# Canonical accountability sync design

This document describes the Supabase manifest foundation. The Windows app's [HarshyPi personal synchronization](SYNC_ARCHITECTURE.md) implements the separate cross-device protocol.

v0.2 ships the private daily-plan manifest and server compare-and-set foundation. The application still uses its existing opt-in task sync, and accountability data stays local. PostgreSQL tests cover replay, conflicts, locked commitments, and cross-account isolation. The new endpoint is dormant in the desktop app while full two-client reconciliation is developed.

## First canonical record

`public.lock_push_daily_plan` accepts a schema-versioned manifest from the authenticated owner. The manifest contains the date and timezone, lock and close timestamps in UTC, scoring-policy parameters, and ordered commitment IDs with due and checkpoint times. Titles, task descriptions, check-in answers, recovery text, and wellness records are excluded. RLS limits reads to that account. The schema excludes free-text fields and the server rejects unknown keys.

Each requested write supplies a mutation UUID and base revision. The server serializes mutations per owner and day, records a receipt in the same transaction, replays the same receipt on an identical retry, and returns the canonical record on conflict. The server rejects edits to a locked commitment list. A current committed day can be changed to a rest day while retaining the original snapshot. The TypeScript projection, envelope builder, and acknowledgment adapter define the boundary for a future persisted outbox.

## Migration order

1. Add an explicit per-account opt-in with a preview. For existing local days and same-day plans from two devices, show both snapshots and require a choice. Preserve local history. Do not choose a winner from a client timestamp.
2. Persist versioned manifest mutations in SQLite in the same transaction as the local edit. Process FIFO per date, retry with the same UUID, and acknowledge only accepted receipts. Keep unresolved conflicts visible. Existing task sync and offline workspace operations continue independently.
3. Sync task completion transitions as durable events with task ID, UTC timestamp, and immutable event ID. Replay in canonical revision order. Preserve local task content and local historical corrections when adopting a remote plan.
4. Make check-in IDs canonical from plan identity, check-in origin, and originally scheduled UTC instant. Sync a minimal presence receipt, grace state, and submitted/dismissed state. Keep free-text replies and AI memory local. Ownership of delivery must be explicit. A missed observation or offline device must never create an inferred penalty.
5. Promote deterministic scoring after canonical check-in state is available. Store score events, finalized scores, and historical corrections as versioned facts. Compute from identical snapshots and deterministic ordered events. Compare score results on both clients before publishing a single account-level score.
6. Sync recovery status, due/start timestamps, and scoring-relevant preferences. Keep recovery descriptions, check-in responses, wellness data, and coaching memory local. Add more content only with granular consent and an independently tested privacy boundary.

Shared goal reports continue to use their existing authenticated server receipts and completion deduplication. Friend sharing continues through its explicit permission-checked summaries. The canonical API is owner-only and does not add a new friend disclosure.
