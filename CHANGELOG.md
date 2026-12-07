# Changelog

## 0.3.1

- Open workspace setup on the first Windows launch, with a local-only option and automatic HarshyPi connection when enabled for the workspace owner.
- Restore an existing HarshyPi profile on a fresh computer and retry in the background when the Pi or Tailscale is unavailable.

## 0.3.0

- Added private HarshyPi synchronization with durable offline uploads, incremental downloads, device enrollment, conflict review, and opt-in private records.
- Added a lightweight, standalone SQLite sync service with versioned validation, per-device credentials, backup rotation, and systemd deployment units.

## 0.2.2

- Added short transitions for startup, page changes, and overlays. The animations respect Windows and Lock It reduced-motion preferences.

## 0.2.1

- Replaced the check-in form with a chat. The coach types one question at a time, follows up on vague answers, and keeps the conversation available when reopened.

## 0.2.0

- Hardened check-in recovery across restarts, clock changes and unavailable windows. Persisted delivery observations and locked schedule snapshots keep deductions attributable to time the app could observe.
- Added conversational check-ins, quick-add and upcoming-commitment navigation, notification history, and app diagnostics.
- Added native show/hide, Windows notification registration and notification links to a specific task, check-in, or recovery action.
- Added context-aware Ollama prompts, private AI diagnostics, and optional reviewable coach observations. The built-in rules still make the scoring-related decision.
- Added an owner-only canonical daily plan foundation, a two-account smoke runner, an Ollama benchmark runner, and isolated Windows installer acceptance tests.

## 0.1.0

- Foundation: desktop shell, original Lock It mark, responsive dashboard, onboarding, SQLite repository and isolated demonstration workspace.
- Accountability: task scheduling and templates, committed plan snapshots, check-in instances and clarification history, score ledger, recovery plans and notification center.
- Coaching: seven tone presets, five intensity settings, built-in validation, optional Ollama transport, daily and weekly reviews.
- Personal tools: productivity charts, heatmap, task-linked focus timers and private wellness journal.
- Optional online features: Auth-backed friend requests, opt-in summaries, shared goals, alerts, Realtime subscriptions and task synchronization with conflict resolution.
- Validation: domain and persistence tests, SQL permission tests and Playwright workflows. Windows distribution and hosted integrations require environment verification.
