# Lock It development handoff

See [Project State](PROJECT_STATE.md) for the December 12 audit and [Multi-agent Workflow](MULTI_AGENT_WORKFLOW.md) for assigned worktrees, ownership, and integration.

The 0.4.0 workspace update is documented below. Live HarshyPi observations date to December 7, 2026, Eastern time. Check the working tree and, for an authorized production task, the live service before making changes.

For the v0.5.0 integration status, use [Project State](PROJECT_STATE.md#december-13-v050-integration). The integration branch contains all three reviewed workstreams. Use the separate `rc050fresh` and `rc050upgrade` Windows QA identities for installer acceptance.

## December 13 sync handoff

Review `workstream/harshypi-sync` for the 0.5.0 service candidate. The patch stays within the Sync-owned Python service and tests. The health response adds operational provenance fields. Authenticated identity, exchange envelopes, the wire record schema, SQLite schema and policy versions remain compatible. Existing deployments use a code-only upgrade. An older backup requires a staged new server identity, revoked backed-up credentials and explicit reconciliation before any existing client rejoins. [Upgrade and restore runbook](HOMELAB_DEPLOYMENT.md#backup-restore-and-rollback)

To reproduce the Windows matrix, set `LOCK_IT_TEST_PYTHON` and point `LOCK_IT_TEST_PI_SERVER` to `sync-server/server.py` in a disposable export of `89097aa6be209c38b12aaab8a934a630456364c5` that includes its companion schema files. Then run `npm.cmd run check` and `npm.cmd test`. Run `python -B sync-server/test_server.py -v` for HTTP protocol and restore checks. For the Sync browser suite set `LOCK_IT_E2E_PORT=4182` and `LOCK_IT_USE_EDGE=1`, then run `npm.cmd run test:e2e -- e2e/pi-sync.spec.ts --workers=2`. Use synthetic fixtures only.

Integration still owns release acceptance on two installed QA identities. Before live Intentions opt-in, verify the actual deployed bundle, private routes, resource ceilings and backup/export schedule, and rehearse downgrade on a copy of the target database. Keep full journal history until Integration reviews a protocol for retention that preserves old clients, accepted receipts, and deletions.

## December 13 analytics handoff
For the 0.5.0 analytics review, use `workstream/analytics-ux` implementation commit `7958c49613d0c5f783acfffff2fd5ca4bb1fc6fc`. The workstream handoff records the read-only projection rules, Windows checks, and remaining native accessibility acceptance. [Analytics workstream handoff](workstreams/ANALYTICS.md)

## Where to resume

1. Read [AGENTS.md](../AGENTS.md) and run `git status --short`. Commit `451ac16` contains the original synchronization implementation, `45d7fd4` adds deployment and backup integration, and `89097aa` adds first-launch automatic enrollment. The [Intent Reinforcement report](INTENT_REINFORCEMENT.md) covers 0.4.0.
2. Check the [deployment runbook](HOMELAB_DEPLOYMENT.md) for device enrollment, service management, rollback, and recovery. Use the [protocol and storage guide](SYNC_ARCHITECTURE.md) for sync changes and the [troubleshooting guide](TROUBLESHOOTING.md) for connection or cursor issues.
3. The next user acceptance check is an enrollment and sync run across two installed Windows desktops. The next scheduled Windows Restic run is also awaiting confirmation. The live API, Pi-side backup, archive contents, and isolated cross-host sync have already been verified.

## Release and earlier development

The app is at **0.4.0**. The x64 NSIS installer, isolated widget smoke test, and QA toast delivery to Windows notification history passed on December 12, 2026. Build the installer with `npm.cmd run tauri build -- --bundles nsis`. Bundles land under `src-tauri/target/release/bundle/nsis/` and are ignored by Git. Update by quitting Lock It, including the tray process, and running the matching installer over the existing installation.

| Release | Work to preserve |
| --- | --- |
| 0.2.0 | Desktop scheduler and notification hardening, optional Ollama integration, and the Supabase canonical-plan foundation. The [v0.2 report](V0.2_REPORT.md) and [desktop acceptance guide](DESKTOP_ACCEPTANCE.md) record the earlier scope and checks. |
| 0.2.1 | Coach check-ins present one question at a time in a chat composer, retain progress when reopened, and clarify vague answers. The implementation is in `src/components/CheckInChat.tsx` and `src/domain/checkInConversation.ts`. |
| 0.2.2 | Short startup, page, dialog, and popover transitions respect Windows and app reduced-motion settings. Page animation is keyed by pathname so opening a task or check-in through query parameters preserves page state. |
| 0.3.0 | Private HarshyPi sync, enrollment with a backup and preview, durable offline operations, field-level merge and conflict review, and an integrated SQLite backup export. |
| 0.3.1 | First-launch Windows workspace prompt, owner-only Tailscale enrollment, automatic restore of a saved profile, background retries, and a local-only option. Existing workspaces can select **Connect workspace** in the sidebar. |
| 0.4.0 | Intentions, daily and weekly behavioral reviews, progressive training, private cue exports, an optional device-local Windows cue layer, and opt-in Intentions sync with a version-aware HarshyPi service. |

## Code map and invariants

| Area | Owning files and behavior |
| --- | --- |
| Workspace writes | `src/app/workspace.ts` serializes mutations. `src/services/database.ts` selects the repository. `src-tauri/src/database.rs` and `src-tauri/migrations/003_pi_sync.sql` persist the workspace, outbox, conflicts, and per-scope cursors in the same SQLite revision. The browser preview uses IndexedDB. |
| Sync engine | `src/domain/piState.ts` defines envelopes and persisted state. `src/domain/piSync.ts` projects approved fields, queues local operations, applies server replies, reviews conflicts, and recalculates synchronized scores. `src/services/piSync.ts` manages enrollment, scheduled exchanges, and retry. |
| Desktop and UI | `src-tauri/src/pi_sync.rs` validates the private HTTPS endpoint, holds tokens in Windows Credential Manager, bounds requests and replies, and takes local SQLite snapshots. `src/components/PiSyncSettings.tsx` and `src/app/App.tsx` surface enrollment, manual sync, progress, and conflicts. |
| Accountability | `src/domain/tasks.ts`, `src/domain/scheduling.ts`, `src/domain/checkins.ts`, and `src/domain/scoring.ts` own locked plans, stable recurrence and check-in identities, recovery, historical corrections, and scoring. Keep scoring a deterministic function of synchronized inputs and count each eligible occurrence once. |
| Server | `sync-server/server.py`, `sync-server/schema.sql`, and `sync-server/records-v1.json` define the standalone Python and SQLite service. Accepted operation IDs have durable replay receipts. Entity revisions govern conflicts, and sequence cursors govern incremental reads. Regenerate wire schemas with `node scripts/generate-sync-schema.mjs` when changing the projection. |
| Intent Reinforcement | `src/domain/reinforcementModel.ts` owns the versioned record schemas. `reinforcement.ts` manages cue scheduling and lifecycle. `reinforcementReview.ts` manages reviews, training and statistics. Migration 004 stores individual workspaces’ reinforcement state in SQLite along with its transaction revision. `src/pages/Intentions.tsx` and `src/components/Intent*.tsx` own the UI. `src/app/desktopIntentions.ts` connects the Windows tray, widget, and foreground cues. |

Keep the demo local and preserve the workspace through an outage. Keep Supabase personal task sync mutually exclusive with HarshyPi, while retaining permission-scoped Supabase social features. Private response and recovery text, coaching records, and wellness categories require their own explicit sync choices. Keep device secrets out of any workspace export, handoff, or logs. Use the workstation’s own credentials and personal data only after the user confirms the first merge. Run automated tests with synthetic records and the isolated native QA identities.

## Live HarshyPi rollout

- The [private health endpoint](https://harshypi.taildac125.ts.net:8443/lock-it/api/v1/health) was verified over TLS. Use `https://harshypi.taildac125.ts.net:8443/lock-it/api/v1` as the enrollment base URL. The live path is the `/lock-it` mount on the existing tailnet-only HTTPS listener. It proxies to `127.0.0.1:8789`.
- `lockit-sync.service` and `lockit-sync-backup.timer` are enabled. The daemon runs as `lockit-sync`, with code in `/opt/lock-it-sync` and state in `/var/lib/lock-it`. The scheduler launches the verified SQLite backup once daily. Its successful completion triggers `lockit-sync-backup-export.service`.
- The protected export at `/var/lib/homelab-lockit-export/lock-it.sqlite3` is included as `lock-it/lock-it.sqlite3` by `~/projects/homelab/deploy/homelab_backup.py`. The live archive contained both Lock It and Job Scout databases. Both matched their exported digests and passed SQLite integrity checks. The original HomeLab exporter and the before-and-after Tailscale Serve configuration are retained on HarshyPi. Refer to the runbook before changing or rolling back the integration.
- HomeLab Operations discovered the Lock It units. The existing Serve routes, portal, Job Scout, Mission Control, telemetry, and Pi-hole were checked after deployment. The Pi exposes CPU and I/O controllers. The configured cgroup memory ceilings are inactive on this boot. The process showed about 14 MiB resident and 25 MiB peak RSS. Windows HTTPS health checks measured 265 ms median. The Pi's disk-backed test measured 73.5 ms median and 112.5 ms p95 for an upload followed by a pull.
- Deployment used verified OpenSSH over Tailscale. The temporary SSH key was removed, and the disposable HTTPS credential was revoked and confirmed rejected. Obtain authorized access for any later production work. Keep existing HomeLab units, routes, and databases outside the scope of Lock It changes.
- Automatic enrollment was enabled for the verified workspace owner on December 7, 2026. HarshyPi runs Tailscale 1.104.7. Its private `/lock-it/api/v1/enroll` mount forwards to `unix:/run/lockit-sync/enroll.sock`, separate from the bearer-authenticated sync listener. The owner login resides in root-owned `/etc/lockit-sync/enrollment.env`. The prior daemon and proxy configuration are retained in `/var/backups/lockit-sync-enrollment.gZWTjXdV`. The owner-only Windows enrollment, credential reuse on retry, browser-origin rejection, and revocation were verified against the live service. [Automatic setup runbook](HOMELAB_DEPLOYMENT.md#automatic-windows-setup)

## Verified tests and commands

The 0.3.1 rollout passed TypeScript and lint checks, 48 Vitest tests, 10 Edge browser tests, 3 native Rust tests, and 8 Python API tests on Windows and HarshyPi. HarshyPi ran the enrollment test on its real private Unix socket. The earlier Windows-to-Pi test used an isolated database over a private SSH tunnel and verified upload, pull, automatic restart, and idempotent retry. Actual user enrollment and data transfer between two installed Windows desktops still need to be observed.

```powershell
npm.cmd run check
$env:LOCK_IT_TEST_PYTHON = 'C:/path/to/python.exe'
npm.cmd test
$env:LOCK_IT_USE_EDGE = '1'
npm.cmd run test:e2e
cargo test --release --offline --manifest-path src-tauri/Cargo.toml
& $env:LOCK_IT_TEST_PYTHON -B sync-server/test_server.py -v
```

Set `LOCK_IT_TEST_PYTHON` to a working Python interpreter to include the real Python-server test in Vitest. Set `LOCK_IT_E2E_PREBUILT=1` only after building the current frontend. Run native builds from Visual Studio Developer PowerShell with the x64 MSVC toolchain. The [README](../README.md) lists environment prerequisites.

## Remaining acceptance checks

- Install 0.3.1 on two Windows computers signed in to Tailscale as the workspace owner. Complete the first-launch prompt, or use **Connect workspace** for an existing local workspace. Exercise a task edit, check-in completion, and an offline edit in both directions. Confirm the same plan, check-in status, and score after reconnection.
- Observe the backup Windows computer's next scheduled encrypted Restic run and verify its restored archive includes the Lock It member. The Pi export and archive were verified independently during deployment.

Update this file after materially changing the architecture, shipping an installer, deploying a service, or completing one of these checks. Keep command details and operational procedures in the linked guides.
