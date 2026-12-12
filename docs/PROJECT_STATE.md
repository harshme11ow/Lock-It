# Lock It project state

Audit date: December 12, 2026, Eastern time. The original `main` and GitHub `main` both pointed to `89097aa6be209c38b12aaab8a934a630456364c5` before infrastructure setup. GitHub advertised no tags and its release listing returned zero published releases. The original checkout contained the uncommitted, built 0.4.0 release. Local tag `baseline/v0.4.0` identifies source snapshot `d79a64e`. The integration branch adds development infrastructure.

## Versions and availability

| Version | What it introduced | Evidence |
| --- | --- | --- |
| 0.1.0 | Windows-oriented planner, local and demo modes, snapshots, scoring, check-ins, recovery, coaching, focus, wellness, analytics and optional social. | Commit `876d521`, local NSIS package and later isolated native baseline. Earlier `402a382` contained only an initial text file. |
| 0.2.0 | Runtime-gap-safe scheduling, persisted observations, native notification/shortcut hardening, bounded Ollama context and memory, dormant Supabase canonical manifest. | Commit `e184565`, local installer and isolated 0.1 to 0.2 upgrade. |
| 0.2.1 | Persisted one-question-at-a-time coach chat, contextual follow-ups and corrections. | Changelog and local installer; no standalone version-bump commit in the available history. |
| 0.2.2 | Startup, page and overlay animations with reduced motion. | Changelog and local installer; no standalone version-bump commit in the available history. |
| 0.3.0 | HarshyPi private local-first sync, phase-safe offline queue, conflict review and backups. | Commit `451ac16`, local installer and documented deployment. Backup export integration followed in `45d7fd4`. |
| 0.3.1 | First-launch setup, owner-only Tailscale enrollment, restore and background retry. | Commit `89097aa`, latest GitHub source and personally installed version on the audited PC. |
| 0.4.0 | Intentions, reviews, training, behavioral analytics, external cues, native widget and optional Pi scope. | Repository and latest compiled Windows installer. Local baseline exists. No production rollout recorded. |

Latest personal Windows installer at audit: `src-tauri/target/release/bundle/nsis/Lock It_0.4.0_x64-setup.exe`, SHA-256 `216D30780E0256AF10775FF7F02477824E425D1F4D09EA486F014644C2A003AC`. The installed app was 0.3.1 with SQLite schema 3. GitHub publication, local packaging, desktop installation, and HarshyPi rollout are separate events.

## Feature inventory

| Status | Features and evidence |
| --- | --- |
| Implemented and verified | Personal/demo persistence, onboarding, day/week planning, task CRUD, briefing and lock, check-in chat/clarification, score rules and correction history, recovery, focus reflection, validated backups and CSV behavior. Browser and domain tests cover offline entry, deterministic timing and no downtime penalties. Responsive navigation and reduced motion passed. |
| Implemented and verified | 0.4.0 directive create/edit/archive/restore, if–then rules, outcome history, adaptive suggestions, training assignment/report and phase approval, review saving, wallpaper download, metric calculations and upgrade transaction. Verified local/browser behavior and API compatibility with older servers. |
| Implemented but partially tested | Ancillary planner filters/templates/reordering, full wellness workflow and trend combinations, all dashboard/analytics ranges and debrief variants, print/mobile workflows, all Intentions cue rules and OS timing. Windows QA verified widget routing and toast acceptance in notification history. Actual shell activation, sign-in and sleep/wake remain open. |
| Implemented but disabled by default or conditional | Ollama and its memory, optional sensitive Pi scopes, live social, optional Supabase task sync and native Intentions cues. Built-in rules are default. Hosted social requires configured Supabase. SQL tests cover auth boundaries and receipts; hosted two-account QA remains open. |
| Implemented but not live-verified | Intentions Pi protocol, optional consent and legacy capability handling. Local tests verify projection, replay and conflict. 0.4.0 private scope is unavailable in the installed 0.3.1 client. |
| Partially implemented | Supabase canonical daily-plan owner RPC, CAS schema and TypeScript projection are in source and tested; the desktop publisher is dormant. Social provides friend freshness, authorized summaries, competitive shared goals, inbox, nudges and consent-based alerts. A general activity feed or public leaderboard is absent. |
| Planned or absent | Native iOS sync/client, public leaderboard, full activity feed, broader hosted validation and hands-off desktop updates. The previous static check-in flow was superseded by chat. |

## HarshyPi

Live HTTPS `/lock-it/api/v1/health` returned HTTP 200 with schema 1. The last documented deployment is the 0.3.1-era enrollment service. Health does not expose a package version or Intentions capability. Verified-host SSH could not authenticate during this audit, so exact live source, unit metrics and current timers remain unverified. [Deployment and restore](HOMELAB_DEPLOYMENT.md) · [Protocol](SYNC_ARCHITECTURE.md)

The documented service is Python and SQLite WAL on loopback behind private Tailscale HTTPS with a dedicated low-privilege systemd unit. Automatic owner enrollment uses a separate protected Unix socket. Windows stores the individual bearer credential in Credential Manager; the Pi stores its digest. Core projects profile/scheduling, tasks, templates and transitions, locked plans, check-in state, recovery state, score events/corrections and completed focus sessions. Check-in text, chat, notes, coach observations and wellness categories require separate consent. Intentions adds directives, rules, reviews, outcomes, training and shared reminder settings when supported. Native permissions, local cue journals, foreground app names, running focus timers and secrets stay local.

The local app works offline. Atomic outbox writes, idempotent retries, per-scope cursors and record-revision merges handle reconnection. Conflicting changes surface for review. The daily SQLite backup checks integrity, defaults to 14 copies, and exports to the existing HomeLab archive. A Windows Restic restore still needs confirmation. Historical observation was about 14 MiB RSS and 25 MiB peak, 265 ms median Windows HTTPS health, and 73.5 ms median and 112.6 ms p95 for a disk-backed service exchange. The runbook records configured cgroup limits and that memory ceilings were inactive at measurement. Current load was not measured.

The installed workspace had Pi enabled, no private scopes, zero pending uploads/conflicts, and a last persisted success of December 7 at 2:16:51 p.m. ET. Lock It was closed at audit and no current-user login entry named Lock It was registered. The app must be running to exchange authenticated state; a healthy server alone cannot update the desktop timestamp. No acquired evidence identifies whether the app stayed closed throughout the gap or whether network, credential or exchange failures contributed on an earlier launch. A targeted QA check should distinguish process uptime, endpoint connectivity and authenticated exchange.

## Coaching, social and QA

Built-in rules own adequacy and the offline fallback. Ollama is the optional provider and supports installed model tags through a loopback endpoint or authenticated HTTPS. Seven personalities and five intensity levels are available. Optional memory records limited event types/dates. Prompt context is bounded, answers persisted locally, and model advice cannot modify tasks/scores. No local service answered on the default Ollama port during audit. The benchmark runner and modeled QA are present; current live model latency/quality remains unmeasured.

Supabase is optional. Email/password Auth, profiles, search, friend request/accept/block/revocation, opt-in summaries, shared goals with invitations and idempotent reports, mutual alerts, nudges, inbox and Realtime wiring are implemented. Tests use PGlite for roles/RPC. Hosted deployment and live Auth/Realtime acceptance remain unverified. HarshyPi is distinct from Supabase social.

Audit reruns passed TypeScript and lint, 55 Vitest, 12 Edge Playwright, 9 Python service, and 4 Rust checks. Prior native QA verified installer registration, 0.1-to-0.2 upgrade, widgets and Intentions toast delivery. Remaining concerns include OS-level timing, two-device acceptance, no hosted smoke credentials, limited legacy native harness coverage, growing Pi journal, and backwards-safe recovery when restoring a server behind client cursors. Keep exports and backups private because there is no app-level encryption.

## Workstreams and next milestones

Infrastructure now defines AI, Sync, Analytics and Integration/QA roles. Feature work remains unstarted. [Ownership and integration](MULTI_AGENT_WORKFLOW.md) · [Shared contracts](CONTRACTS.md) · [Roadmap](ROADMAP.md)

Setup verification installed the locked dependencies separately in all four worktrees and generated four distinct Windows app IDs and port pairs. Integration passed TypeScript, lint, 55 Vitest tests and all 12 Edge flows on port 4184 with the two-worker launcher. The new native development configurations were generated and inspected. Native worktree launches and live two-device acceptance are still open.

1. Verify a reproducible release candidate and manual Windows acceptance.
2. Stage two-device sync, then audit and roll out the Pi update only with approval.
3. Improve AI and analytics against stable contracts. Synthetic AI benchmarks, local sync cases and read-only analytics can run in parallel. Shared schemas and release/production steps are sequential.
