# Development decisions

Recorded December 12, 2026.

| Decision | Reason |
| --- | --- |
| Preserve the verified 0.4.0 tree in local tag `baseline/v0.4.0`. | Main and GitHub were at 0.3.1. A temporary Git index snapshots the existing 0.4.0 work without modifying the original branch, index or working files. |
| Use three feature worktrees and one integration worktree. | Each author controls their files and branch. Integration sequences shared changes and reviews cross-feature behavior. |
| Assign separate ports, app IDs and dependencies. | Browser origins isolate IndexedDB. Native IDs isolate app-data folders and credentials. Interactive development uses local-only clients. |
| Retain local-first deterministic scoring. | AI advice, optional sync and cue notifications cannot create scoring facts. Preserve locked inputs and observable events. |
| Negotiate optional sync and keep device settings local. | Older Pi servers continue core sync. Consent and capability gate private data. Supabase social sharing uses its own permission boundary. |
