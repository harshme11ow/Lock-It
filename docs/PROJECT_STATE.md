# Lock It project state

Audit date: December 12, 2026, Eastern time. This report distinguishes checked-out source, compiled artifacts, the installed app, GitHub publication, and the live backend. It is the project-planning baseline.

## Consolidation update

GitHub main and the clean original checkout now point to source **0.4.0** at `83c108bd46dcd6306d92c26daf68c63616fbd43e`. All 52 application paths from the audit are committed. The original audit observations below describe the preceding state. Integration merged the current public application source while preserving the audit, workflow, contracts, and tags. [Release provenance, verification and publication gates](RELEASE_0.4.0.md)

Release consolidation reproduced the 0.4.0 Windows installer from an archive of that exact commit. All 142 tracked files matched after line-ending normalization. The SHA-256 is `2BA5CD11287A86903952771EAC67361F282D464A1D4CD75D8B152CC4F4771CA4`. Fresh Windows QA and native upgrade from 0.3.1 passed with synthetic data. The upgraded SQLite schema passed its integrity check and kept the original synthetic profile, task and locked plan. Both QA identities accepted an Intention toast and showed the compact window. Core backward compatibility passed against a disposable pinned 0.3.1 server. The personal installation remained 0.3.1 and live HarshyPi deployment was outside consolidation.

## 0.5.0 Analytics and UX workstream · December 13, 2026 ET

Implemented and verified in the analytics worktree at `7958c49613d0c5f783acfffff2fd5ca4bb1fc6fc` on the 0.4.0 source baseline. Daily scores, score-event details, commitment and check-in coverage, recovery outcomes, and weekly and monthly reviews use read-only projections over existing records. TypeScript and ESLint passed. Windows Vitest reported 58 passed and one optional Python sync test skipped. The isolated Edge suite passed all 15 flows on port 4183 with synthetic data. Integration review and native accessibility testing remain open. [Analytics implementation and test details](workstreams/ANALYTICS.md)

Installer, installed version, GitHub, and live backend state were outside this validation. The latest documented reproduced installer remains 0.4.0, the last observed personal installation was 0.3.1, the consolidation recorded GitHub source at `83c108b`, and the last documented Pi health response reported schema 1. These observations come from the consolidation and audit, with no live recheck during this workstream.

## Original audit observations

- **Repository source.** Package, Cargo and Tauri metadata say **0.4.0**. The audited integration and feature tip was `437da8120807f6fbfe41608a02a40c4d13211bab`. The local tag `baseline/v0.4.0` identifies the application snapshot `d79a64eeaeec5fe736b60700ce05ea73ec6d2b52`. The integration tip adds development infrastructure to that snapshot.
- **Original checkout.** Local `main` points to `89097aa6be209c38b12aaab8a934a630456364c5`. Its 52 uncommitted entries at audit were retained, with no staged changes. They cover Intentions domain and UI, Windows integration, SQLite migration 004, Pi protocol and server changes, tests, release metadata and documentation. Those changes were captured separately by the local baseline without changing the original checkout.
- **GitHub.** Live refs confirmed that the latest pushed tree is **0.3.1** at the same `89097aa…` commit. Only `main` was advertised. GitHub advertised no tags, and the same-day Releases API check returned zero published releases. Historical versions are backed by local installers and source history.
- **Installed and built.** The workstation has **0.3.1** installed with SQLite schema 3. The app was closed at inspection. The latest compiled production artifact is the **0.4.0** Windows x64 NSIS package. There is no record of a 0.4.0 personal rollout or HarshyPi service deployment.

## Versions and availability

| Version | What it introduced | Evidence |
| --- | --- | --- |
| 0.1.0 | Windows-oriented planner, local and demo modes, snapshots, scoring, check-ins, recovery, coaching, focus, wellness, analytics and optional social. | Commit `876d521`, local NSIS package and later isolated native baseline. Earlier `402a382` contained only an initial text file. |
| 0.2.0 | Runtime-gap-safe scheduling, persisted observations, native notification/shortcut hardening, bounded Ollama context and memory, dormant Supabase canonical manifest. | Commit `e184565`, local installer and isolated 0.1 to 0.2 upgrade. |
| 0.2.1 | Persisted one-question-at-a-time coach chat, contextual follow-ups and corrections. | Changelog and local installer; no standalone version-bump commit in the available history. |
| 0.2.2 | Startup, page and overlay animations with reduced motion. | Changelog and local installer; no standalone version-bump commit in the available history. |
| 0.3.0 | HarshyPi private local-first sync, durable offline queue, conflict review and backups. | Commit `451ac16`, local installer and documented deployment. Backup export integration followed in `45d7fd4`. |
| 0.3.1 | First-launch setup, owner-only Tailscale enrollment, restore and background retry. | Commit `89097aa`, latest GitHub source and personally installed version on the audited PC. |
| 0.4.0 | Intentions, reviews, training, behavioral analytics, external cues, native widget and optional Pi scope. | Repository and latest compiled Windows installer. Local baseline exists. No production rollout recorded. |

Latest personal Windows installer at audit: `src-tauri/target/release/bundle/nsis/Lock It_0.4.0_x64-setup.exe`, SHA-256 `216D30780E0256AF10775FF7F02477824E425D1F4D09EA486F014644C2A003AC`. The installed app was 0.3.1 with SQLite schema 3. GitHub publication, local packaging, desktop installation, and HarshyPi rollout are separate events.

## Feature inventory

Verification is scoped to the named automated or QA environment. An entire screen can have implemented controls alongside narrower acceptance coverage.

| Area | Classification | Coverage and limits |
| --- | --- | --- |
| Workspace and shell | Implemented and verified | Accountless local onboarding, separate demo and personal storage, responsive and keyboard navigation, startup/page/dialog animation and system or app reduced-motion preference. |
| Task planning | Implemented and verified | Create, edit, complete, reopen and move tasks. Daily and weekly scheduling, commitment locking, recurrence and local reload. Date and recurrence rules have deterministic tests. |
| Planner controls | Implemented but partially tested | Templates, categories, priority and status filters, reminders vs scored tasks, subtasks, scheduled start/due times, estimates, check-in checkpoints, notes, drag/keyboard reorder and edge cases across every control. |
| Accountability schedule | Implemented and verified | Morning planning, per-task/interval/fixed check-ins, persisted observations, lock schedule snapshots, grace, downtime recovery, daily boundaries/timezone, pause/snooze and stable occurrences. Some real Windows lifecycle paths remain open. |
| Chat and recovery | Implemented and verified | Typed conversation, resumed drafts, targeted clarification, progress/evidence/next-action collection, correction, and user-confirmed recovery with achievable action and timing. |
| Scoring and history | Implemented and verified | Provisional and finalized results, equal-weight locked commitments, explicit excusals and reasoned corrections, rest/unrated days, replay-safe deductions and event history. |
| Built-in AI rules | Implemented and verified | Adequacy, contextual questions and deterministic fallback, simulated provider failures, seven tones and five intensities. |
| Ollama and memory | Implemented but disabled on audited machine | Optional local or authenticated remote Ollama, model discovery, structured replies, cancellation, session diagnostics and opt-in structured memory. Fixture-tested transport. Live quality and latency still need benchmarking. |
| Focus | Implemented and verified | Task-linked stopwatch, countdown and Pomodoro, persisted pause/resume, end and reflection, session history. Coverage is stronger for persistence than Windows timer edge cases. |
| Wellness | Implemented but partially tested | Private meal, hydration, workout, sleep and rest-day journal, editing/filtering and seven-day trends. Core journal privacy tested; full metric and input combinations remain open. |
| Accountability analytics | Implemented but partially tested | Dashboard score and upcoming work, intraday/finalized charts, date ranges and rolling average, category completion, heatmap, focus and recovery metrics, score-event history and daily/weekly review. Tested key browser flows and domain inputs; every visualization/filter permutation remains open. |
| Intentions and training | Implemented and verified locally | Editable directives, archive/restore, if–then rules and history, independent awareness/execution, reported obstacles and tips, daily/weekly reviews, optional 14-day journey, challenge library and progression with approval, and behavior metrics with explicit unknowns and sample sizes. |
| Intentions reminders and external cues | Implemented but partially tested | Scheduler, quiet hours/focus/rest/cap/snooze/expiry, manual and event cues, printable HTML cards/checklists, PNG wallpapers, manual iPhone setup, native tray/widget and opt-in executable matching. Unit/browser tests and native QA cover representative paths. Real sign-in/sleep, foreground triggering and clicking a shell toast remain open. |
| Notifications | Implemented but partially tested | In-app groups and history, check-in/recovery/task/toast routes, Windows permission diagnostics, startup and minimize-to-tray, quick-add, optional Intentions tray/notifications, and preferred reminder device. QA exercised routing, native broker acceptance and isolated tray/startup controls. |
| Settings and backup | Implemented and verified for key paths | Display name, IANA timezone, time/date format, reduced motion, schedule/quiet hours/weekdays/grace/pause, default scoring and caps, provider and privacy controls, sync enrollment/disconnect and pending/conflict status, JSON backup/confirmed restore, CSV exports. Coverage includes backup validation and SQLite revision safety. |
| Private Pi core | Implemented and verified locally; enabled on the audited client | Source/client/server fixtures, live health and earlier deployment evidence. Authenticated production exchange was not run in this audit; full two-device acceptance remains open. |
| Private Pi optional scopes | Implemented but disabled here | Responses/notes, chat/debriefs, structured coach memory and wellness categories. The audited client has no optional scopes. 0.4.0 Intentions is additionally gated on server capability and version. |
| Supabase | Implemented but conditional; personal task sync off here | Optional Auth, social UI/RPCs and task sync with permission checks, local fixture coverage and hosted acceptance pending. |
| Supabase canonical plan | Partially implemented | Owner-only compare-and-set manifest, receipts and TypeScript projection exist and have local SQL tests. The desktop publisher is dormant. |
| Product gaps | Planned or not implemented | Native iOS sync/client is a documented future design. Public leaderboard, generalized activity feed, automatic desktop updater and in-toast action buttons have no shipped implementation. A leaderboard or feed is a product decision, with no evidence of a committed release plan. |
| Earlier check-in form | Deprecated/superseded | The sequential chat composer is the supported check-in route. Older changelog and QA records remain useful historical evidence. |

**Scoring contract.** For a rated day, the engine clamps `100 − 100 × overdue incomplete / eligible commitments − check-in points` to 0–100. Defaults are two points per unresolved eligible check-in and a ten-point daily cap. Locks preserve the commitment set, timezone, deadlines, policy and close time. Runtime gaps cannot create a new penalty; rest days and zero eligible commitments are unrated. Explicit excusals and finalization preserve an audit trail. Intentions awareness and follow-through use separate metrics and do not enter the score. [Score rules](SCORING.md)

## HarshyPi

Live HTTPS `/lock-it/api/v1/health` returned HTTP 200 with schema 1. The last documented deployment is the 0.3.1-era enrollment service. Health does not expose a package version or Intentions capability. Verified-host SSH could not authenticate during this audit, so exact live source, unit metrics and current timers remain unverified. [Deployment and restore](HOMELAB_DEPLOYMENT.md) · [Protocol](SYNC_ARCHITECTURE.md)

The documented service is Python and SQLite WAL on loopback behind private Tailscale HTTPS with a dedicated low-privilege systemd unit. Automatic owner enrollment uses a separate protected Unix socket. Windows stores the individual bearer credential in Credential Manager; the Pi stores its digest. Core projects profile/scheduling, tasks, templates and transitions, locked plans, check-in state, recovery state, score events/corrections and completed focus sessions. Check-in text, chat, notes, coach observations and wellness categories require separate consent. Intentions adds directives, rules, reviews, outcomes, training and shared reminder settings when supported. Native permissions, local cue journals, foreground app names, running focus timers and secrets stay local.

The local app works offline. Atomic outbox writes, idempotent retries, per-scope cursors and record-revision merges handle reconnection. The server merges compatible non-overlapping edits against the base revision. Overlapping edits require review. Conflicts can keep local or server state, with a retain-both option where the data type supports it. Locked plans use a canonical date and preserve history. Tombstones keep deletions from returning on replay.

- **Operations.** The dedicated daemon runs as `lockit-sync`, has its own state directory and binds loopback port 8789. The last deployment used the private `:8443/lock-it` Serve route, verified TLS, and no Funnel. The service bounds request size and batch/concurrency, uses parameterized SQL, and validates versioned records. One private workspace is served per database. Device revocation is available. The live route and application version were not accessible by SSH in this audit.
- **Backups.** A daily systemd timer uses SQLite's backup API, verifies integrity, defaults to 14 copies, and publishes a protected export to the existing HomeLab archive. The prior deployment checked archived Lock It and Job Scout file digests and integrity independently. The next Windows Restic restore still needs confirmation. Recovery uses an isolated integrity check before replacing the service database, preserves WAL/queues and reviews device revocations and cursors before re-enrollment.
- **Capacity.** December 7 measurements included about 14 MiB RSS and 25 MiB peak, 265 ms median Windows HTTPS health, and 73.5 ms median/112.6 ms p95 for a disk-backed exchange. The service unit specifies 25% CPU quota, 48 MiB memory pressure and 80 MiB memory ceiling; memory controller settings were inactive at the recorded audit. Current process counters and timer completion remain unknown.
- **Intentions rollout.** 0.4.0 ships local Intentions and an opt-in sync client/server contract. The authenticated device response must advertise `intentions: true`. On older servers the client continues core sync and retains Intentions changes locally for later transfer. The installed 0.3.1 client cannot select the scope; there is no documented 0.4.0 Pi rollout. Health schema 1 cannot prove the capability. HomeLab two-device convergence and reminder ownership under offline handoffs remain unverified.

**Why the timestamp is December 7.** The installed workspace has Pi enabled, no private scopes, zero pending uploads/conflicts, and a last persisted success of December 7 at 2:16:51 p.m. ET. Lock It was closed and its current-user launch-at-login entry was absent at inspection. The desktop timer only runs with the app process available. The saved timestamp advances after an authenticated exchange even if no changes were waiting. The health poll only checks server reachability, so it leaves the timestamp unchanged. Whether the app stayed closed throughout the gap or whether earlier network, credential or exchange failures contributed remains unknown. The audit left client and server state unchanged.

### Schema inventory

| Store | Contract |
| --- | --- |
| Desktop SQLite | Migration 001 creates `workspace` and `workspace_record`; 002 adds scheduler observations and structured coach memory; 003 adds Pi connection state, outbox/cursors/conflicts and the personal-provider constraint; 004 adds validated reinforcement JSON. SQLite uses WAL, foreign keys and optimistic revisions. Workspace state and outbox updates share a transaction. |
| Browser IndexedDB | Same validated workspace shape with separate demo and personal keys. Playwright uses isolated contexts and a worktree-specific origin. |
| HarshyPi SQLite | `meta`, `devices`, `changes`, `heads`, `receipts`; scope/sequence index, per-record revisions, unique operation receipts and token digests. Bounded v1 wire validation comes from the generated schema. Change/history retention is a growth consideration. |
| Supabase PostgreSQL | First migration adds profiles, permissions, friends/blocks, summaries, inbox, goals, memberships/reports, tasks and mutation receipts. The second adds owner-only canonical plans and receipt storage. RLS and authenticated RPCs enforce private records and consent. Deployment of these migrations to a hosted project is unverified. |
| Backups | JSON validates schema and duplicate IDs, clears online connection metadata and resets native Intentions consent. Network credentials are excluded. Raw SQLite and exported files rely on OS or backup encryption controls. |

## AI accountability engine

The default built-in coach uses deterministic rules to distinguish concise evidence from generic answers and asks targeted follow-ups. It persists the conversation so the user can resume or correct a reply. Context includes nearby task intent and completion criteria, deadline, current score, recent missed commitments and up to two open recovery actions. Recovery prompts collect an obstacle, a smaller achievable action and a time for user review. The recovery result is measured separately on analytics. Daily and weekly reviews summarize progress and future actions. Intentions adds behavior-specific suggestions and an explicit optional coach request for review answers.

- **Provider and models.** Built-in Rules and Ollama are the two adapters. The app lists existing Ollama model tags and accepts a configured installed model. It has no bundled model or cloud-provider adapter. Llama 3.2 1B and Qwen 2.5 1.5B Q4_K_M are benchmark candidates, with no measured results from this workstation. Default local Ollama did not answer on port 11434 during the same-day audit, and the installed workspace selected Rules.
- **Tone.** Encouraging, Gentle Coach, Professional, Direct, Tough Love, Blunt and Analytical. The five levels are Relaxed, Supportive, Standard, Strict and Highly structured.
- **Memory and fallback.** Opt-in memory stores limited structured event kinds and dates for deadline follow-through, recovery and clarifications. Settings can inspect, delete and disable it. Advisory requests have bounded prompts, validate structured output, and have timeouts/cancellation. Local transport uses loopback; remote transport requires HTTPS and a session-only bearer token. Diagnostics record status/latency without prompt or response text. Invalid model output or an unavailable provider returns to rules. Model verdicts cannot alter adequacy, task state or score.
- **Verification limit.** Local tests cover valid/invalid output, unavailable service, timeout, cancellation, privacy and fallback. A native QA fixture previously reached an Ollama-shaped loopback transport. Live response quality, latency and memory consumption remain unmeasured on the target hardware. [AI guide](AI_ENGINE.md)

## Social functionality

Supabase is optional and independent of HarshyPi. The code includes email/password registration and sign-in, in-memory Auth sessions, online profiles and invite codes, user lookup, accepting/removing/blocking friends, share-per-friend settings, and online account deletion while keeping the local workspace. Permission-checked summaries include score, completion count, goal progress and activity freshness. A freshness indicator is implemented; there is no chronological public activity feed.

Shared goal types are Collaborative, First to finish, Complete by deadline and Consistency challenge. Goals have invitations, membership and authorized progress reports; a mutation ID prevents duplicate completion reports. This is the implemented competitive feature. There is no global ranking, general-purpose public leaderboard or verified anti-cheat tracking. Reports use participant-entered outcomes.

The in-app inbox and Realtime subscriptions support friendship, goal and intervention notifications. Nudges and intervention require the relevant consent. Alert logic applies freshness, quiet timing, rate limits and rest-day restrictions. Optional personal task sync has a separate outbox, conflict handling and own-account RLS, and cannot run alongside Pi personal sync. Private check-in text, wellness and Intentions are outside social disclosure.

PGlite tests exercise role boundaries, receipts, revocation, alerts, goals and isolation. The hosted two-account smoke runner exists. Real Auth, Realtime, live permissions, and deployment of the Supabase migrations are unverified. The owner-only canonical plan is a tested contract with no active client publisher. [Database guide](DATABASE.md)

## Quality and release readiness

- **Latest tests.** TypeScript and ESLint passed on Integration. All 55 Vitest tests and 12 Edge browser tests passed using the isolated launcher. The direct nine-test local Python service suite and four Windows Rust tests passed on the same-day application baseline. An initial six-worker Edge run timed out in two scenarios during concurrent dependency installs. The two-worker rerun passed both and the rest of the suite. E2E tests use synthetic accounts/workspaces and simulated desktop sync paths.
- **Native.** Earlier isolated QA verified a 0.1-to-0.2 upgrade, launch-at-login registration toggling, native SQLite, clean process restart and close-to-tray. 0.4.0 QA verified the launch argument, compact window, routing and Windows notification history delivery. Rust exercised migration 003 to 004 with preserved task data and cursor, failed transaction rollback, URL boundaries and isolated Credential Manager round-trip. Real Windows sign-in, sleep/wake, toast click, actual foreground detection, and all new native worktree launches remain open.
- **Known gaps and debt.** No automated GitHub release pipeline is checked in; release artifacts are local. Some older native QA assertions target 0.2.0. Current Vite builds warn about a large chunk and dependency annotation handling. Pi changes/receipts and tombstones grow; test a staged restore when client cursors are ahead. Hosted Supabase and live Ollama have no verified current acceptance. No new production defect was reproduced in this documentation audit.
- **Security and integrity.** Shared settings are scoped; local files, review text and backup archives still need protection. Backup restore must preserve relevant revocations, and credentials must stay out of logs/reports. Core trust boundaries remain Windows Credential Manager, private Tailscale + owner enrollment, protected Pi state and authenticated Supabase RLS. Separate provider selection and transactional saves matter for consistency.
- **Release gate.** 0.4.0 is ready for controlled QA and has a verified local artifact. Broader release acceptance depends on native lifecycle tests, staged cross-device convergence and backup recovery, and an explicitly authorized rollout. [Windows QA](DESKTOP_ACCEPTANCE.md) · [0.4.0 evidence](INTENT_REINFORCEMENT.md)

## Workstreams and next milestones

Infrastructure is implemented locally via `a385979` and `437da81`. Worktrees are independent under the original checkout's ignored `.lock-it-tools/worktrees/` directory. Each has its own dependencies, test output, assigned Vite/Playwright ports and generated native app ID. No feature-specific commits appeared on the three branches during the audit. There is no evidence that the roles have begun implementation.

| Branch and worktree | Active responsibility | Main code owned |
| --- | --- | --- |
| `main`, original checkout | Historical committed GitHub baseline plus local 0.4.0 files | Protected by workflow. Current work lands via Integration after approval. |
| `workstream/ai-accountability`, `ai` | AI accountability | `src/services/ai.ts`, coach context, adequacy and conversation, `CheckInChat.tsx`, Ollama benchmark. |
| `workstream/harshypi-sync`, `sync` | HarshyPi sync | Pi state/projection/transport, sync UI, native sync adapter, Python service, wire schema, deployment and sync tests. |
| `workstream/analytics-ux`, `analytics` | Analytics and UX | Overview/Analytics, behavioral progress views, analytics domain and focused UI tests. |
| `integration/multi-agent`, `integration` | Integration and QA | Shared workspace models, scheduling, check-in state, scoring, stores, migrations, route/config, lockfiles, QA and release packaging. |

Contract owners coordinate changes to serialized types, migration order, score/check-in invariants, private scopes/receipt behavior and native capabilities. Integration reviews each merge and regression gate. [Ownership and integration](MULTI_AGENT_WORKFLOW.md) · [Shared contracts](CONTRACTS.md) · [Roadmap](ROADMAP.md)

Setup verification installed the locked dependencies separately in all four worktrees and generated four distinct Windows app IDs and port pairs. Integration passed TypeScript, lint, 55 Vitest tests and all 12 Edge flows on port 4184 with the two-worker launcher. The new native development configurations were generated and inspected. Native worktree launches and live two-device acceptance are still open.

1. **Close 0.4.0 release acceptance.** Reproduce the installer from an exact release candidate. Run fresh and schema-3 upgrade paths on isolated Windows identities, then exercise sign-in, sleep/wake, foreground behavior and physical notification activation. Attach checks and artifact digest before publication.
2. **Prove safe synchronization.** Stage two Windows QA clients and a disposable Pi service. Verify consistent locked plans and scores, offline replay and conflicts, private Intentions consent, preferred reminders, device revocation and restore with an older cursor. Audit the live host before an approved rollout, then verify deploy capability and backup scheduling.
3. **Improve coaching and progress visibility.** Benchmark real Ollama models using synthetic input, improve deterministic adequacy fixtures, and refine read-only score/recovery/behavior timelines. Validate optional social hosting with two approved test accounts before treating that part as live-ready.

Synthetic AI evaluation, local sync testing, read-only analytics and documentation can run in parallel. Shared schema, scoring, check-in or migration changes land through the owner before dependent feature work. For deployment, the sequence is staged QA, preflight and backup, user approval, rollout, live verification and documented recovery.
