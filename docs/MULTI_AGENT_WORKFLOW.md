# Multi-agent workflow

## Local layout

Consolidation reconciled published application commit `83c108b` into Integration. The historical audit and local-only worktree launcher are retained. Start feature implementation from the reviewed common Integration tip. [Release provenance and gates](RELEASE_0.4.0.md)

The original checkout is clean on the published 0.4.0 application commit. All four worktrees are under the original checkout’s ignored `.lock-it-tools/worktrees/` directory. `baseline/v0.4.0` retains the pre-publication snapshot. The reviewed Integration consolidation commit is the common starting point for feature work. Worktrees use independent files, install directories, frontend build outputs, test artifacts and Cargo target directories.

| Assignment | Folder | Local branch | Vite / Playwright | Windows development app ID suffix |
| --- | --- | --- | --- | --- |
| AI | `ai` | `workstream/ai-accountability` | 1431 / 4181 | `.dev.ai` |
| Sync | `sync` | `workstream/harshypi-sync` | 1432 / 4182 | `.dev.sync` |
| Analytics | `analytics` | `workstream/analytics-ux` | 1433 / 4183 | `.dev.analytics` |
| Integration and QA | `integration` | `integration/multi-agent` | 1434 / 4184 | `.dev.integration` |

Open each folder as a distinct VS Code window or Codex project. From the original checkout in PowerShell:

```powershell
code -n '.lock-it-tools/worktrees/ai'
code -n '.lock-it-tools/worktrees/sync'
code -n '.lock-it-tools/worktrees/analytics'
code -n '.lock-it-tools/worktrees/integration'
```

From the selected worktree root, verify `git rev-parse --show-toplevel`, `git branch --show-current`, and `git status --short`. Use PowerShell 7 and a Node version supported in [README](../README.md).

```powershell
.\scripts\worktree-dev.ps1 -Action Setup
.\scripts\worktree-dev.ps1 -Action Web
.\scripts\worktree-dev.ps1 -Action E2E
.\scripts\worktree-dev.ps1 -Action Config
.\scripts\worktree-dev.ps1 -Action Desktop
```

Run each command separately. Web and Desktop share the worktree’s dev port, so stop Web before starting Desktop. Desktop also requires MSVC developer environment, Rust and WebView2. It generates an ignored Tauri overlay with the worktree’s application ID and product name. Launch native development through the helper so it uses that ID. Interactive Web/Desktop disables Supabase and HarshyPi clients via the worktree mode flag. Playwright uses two workers, fresh browser contexts, and a strictly bound port. It avoids service environment files and mocks IPC. Vitest uses synthetic local fixtures and a disposable Python database when `LOCK_IT_TEST_PYTHON` is set. Native release acceptance uses Integration’s dedicated QA IDs. The integration agent coordinates any use of the global shortcut, Windows registry acceptance, or packaged QA IDs.

## Ownership matrix

| Primary owner | Files and responsibility | Coordinate before editing |
| --- | --- | --- |
| AI | `src/services/ai.ts`, `src/domain/checkInCoach.ts`, `checkInConversation.ts`, `coachContext.ts`, `src/components/CheckInChat.tsx`, `scripts/benchmark-ollama.mjs`, `docs/AI_ENGINE.md`, `src/tests/check-in-conversation.test.ts`, AI cases of `src/tests/storage-ai.test.ts` via review. | Persisted check-in shape and adequacy effects, `checkins.ts`, scoring, native Ollama IPC, whole-file edits to mixed test suites. |
| Sync | `src/domain/piState.ts`, `piSync.ts`, `src/services/piSync.ts`, `src/components/PiSyncSettings.tsx`, `src-tauri/src/pi_sync.rs`, `sync-server/`, `deploy/harshypi/`, `scripts/generate-sync-schema.mjs`, sync docs, `src/tests/pi-sync.test.ts`, `e2e/pi-sync.spec.ts`. | Shared Workspace types, schema and migration ordering, scoring recomputation contract, Tauri registration, Supabase and settings entry points. |
| Analytics | `src/pages/Analytics.tsx`, `src/pages/Overview.tsx`, `src/components/IntentAnalytics.tsx`, `IntentOverview.tsx`, `src/domain/analytics.ts`, analytics-specific new tests and styles. | `CheckIns.tsx` page-shell presentation via Integration, coach transcript via AI, shared CSS/nav, score definitions, and Intentions models. |
| Integration | `src/domain/model.ts`, `checkins.ts`, `scheduling.ts`, `scoring.ts`, `tasks.ts`, `calendar.ts`, `dailySync.ts`, `reinforcement*.ts`, `src/app/`, `src/services/database.ts`, `src/pages/CheckIns.tsx`, `Settings.tsx`, shared CSS/routes, `src-tauri/src/main.rs`, native metadata and migration sequence, `supabase/`, package and Cargo locks, QA configs and shared test gates. Other files remain with Integration until assigned. | Propose any cross-stream change and ask affected owners to review. Record the final contract and migration order. |

## Integration and handoff

1. Each agent verifies its checkout, reads the release baseline and contracts, and commits focused work to its own branch. Record the commit, contract impact, tests and blockers. Integration exclusively edits shared domain shapes, scoring, migrations and application stores.
2. Integration reviews the proposed diff and runs the affected checks. For a shared change, land the smallest backward-compatible prerequisite on Integration first. Each affected agent brings that prerequisite into its own branch with a normal merge and retests.
3. For a typical independent batch, integrate Sync, then AI, then Analytics. Acquire owner review first, merge one branch at a time with `git merge --no-ff <reviewed-branch>`, then run typecheck/lint, unit tests and affected browser flows before the next merge. If checks fail, resolve on Integration with the owner. The baseline tag stays available for comparison and isolated QA exports.
4. Validate the combined work with the full regression suite, native Rust/QA and reproducible packaging. Record results and version provenance in project state. The user authorizes any main merge, GitHub push or external deployment. Never merge into a dirty main checkout.

## Parallel boundary

AI can work on synthetic fixtures, Ollama benchmarking and advisory messages. Sync can work on protocol validation, console tools and local outbox/merge testing. Analytics can work on read-only views and derived presentation. Those activities can overlap while Integration reviews the baseline. Persisted check-in/AI changes, scoring policy, a new schema/migration, shared navigation, or canonical transport go through the shared-contract owner before dependent work. Live server audit, authorized rollout, then two-client acceptance are sequential.
