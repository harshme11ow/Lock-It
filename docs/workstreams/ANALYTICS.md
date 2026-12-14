# Assignment · Analytics and User Experience Engineer

0.4.0 already has score charts, recovery and focus indicators, behavioral filters, outcome and coverage rates, and training heatmaps. First improve the existing timeline and empty/unknown-state presentation against synthetic data. Reuse domain output and accessible chart descriptions. Integration owns any new domain shape, scoring rule or persisted state.

Work in the `analytics` worktree on `workstream/analytics-ux`. Verify branch, root and status. Read [AGENTS](../../AGENTS.md), [contracts](../CONTRACTS.md), [workflow](../MULTI_AGENT_WORKFLOW.md), [project state](../PROJECT_STATE.md), and [scoring](../SCORING.md). Your objective is to make progress and recovery visible without changing existing policy or persisted records.

- Own Overview and Analytics screens, `src/domain/analytics.ts`, `IntentAnalytics.tsx`, `IntentOverview.tsx`, and new focused analytics tests/styles. Work on useful timelines, recovery follow-through, score-event visualization, empty and unknown states, responsiveness and accessible keyboard operation.
- Consume current `Workspace`, score-events, check-in and Intentions records as read-only snapshots. Honor explicit timezones and sample counts. Preserve rest/unrated states, no inferred failures from missing data, and the distinction between accountability and behavioral metrics. Do not infer new score rules.
- AI owns chat/composer and provider behavior. Integration owns the shared Check-Ins page shell, styles, navigation, stores, manifests and schemas. Propose shared edits before implementation. Read-only fixtures and presentation can proceed immediately.
- Acceptance requires stable analytics against synthetic workspaces, accessible chart data and controls, preserved navigation and reduced-motion behavior, and no new data exposure. Run `npm.cmd run check`, `npm.cmd test`, and affected Playwright flows on the assigned port. Commit and hand off exact refs, results and blockers. Keep personal data, production and main outside the assignment.

## 0.5.0 implementation handoff · December 13, 2026 ET

Starting point was the clean `analytics` worktree on `workstream/analytics-ux` at shared baseline `60042f0bc90a34ad52e3c79f98985d9982f88a80`. The source version is 0.4.0 during development targeting 0.5.0.

- Overview prioritizes today’s score, the next check-in, and commitments ahead of Intentions. The timeline links into today's Analytics view. Rest days, unrated days, and provisional scores have separate labels.
- Analytics keeps the finalized score chart, rolling average, category completion, and activity heatmap. The chart uses calendar spacing and breaks at dates without a rating. The daily data table opens the corresponding score-event timeline by keyboard. That timeline uses the stored reason, before/after values, record timestamp, and policy version. Filters distinguish deductions, historical corrections, and other events.
- Locked commitment counts come from stored daily scores. Required check-in response coverage uses eligible answered or past-grace check-ins and omits dismissed entries, open grace windows, and runtime-gap recoveries. An eligible eventual answer can count even when it arrived late. The measure describes response coverage and has its own denominator.
- Recovery groups plans by their start date in the workspace timezone. Status reflects the latest recorded completion and scheduled deadline. Completed on time, completed late, past-due open, and open before the deadline are shown separately. The journal remains available through the existing Wellness page, with recorded-day coverage in period reviews.
- Weekly and monthly reviews cover the last 7 or 30 complete local days. Average score changes require three finalized ratings in each period. Deadline comparisons require seven days with known task records and at least five deadlines in each of two distinct time windows. Repeated misses require the same recorded series on two or more finalized days. Exact repeated check-in reports are counted across distinct days. These are descriptive comparisons.
- Intentions compares the selected 7- or 30-day range with the prior equal-length range. The current range includes today. Rate changes require five known answers per metric in each range. Both periods show denominators and exclude unknown answers from the outcome rates. Trend data is available as a labeled table.

### Limitations and integration

Older records may contain finalized scores with sparse or missing event and task history. The score table still shows the stored result. The timeline shows only recorded events, and deadline patterns use only identifiable commitments from finalized scored days. Recurrences without a series ID do not contribute to repeated-miss results. Small samples stay visible without comparison claims.

Integration can review this as a presentation and read-only projection change. Routes, score policy, persisted model, stores, migrations, and transport contracts require no changes. Use the existing isolated Analytics launcher and synthetic data for review. Native assistive-technology acceptance requires isolated Windows QA. Installer, personal profile, GitHub, and live services are outside this workstream verification.

### Verification

- Windows analytics worktree, Node 26.13.1. `npm.cmd run check` passed TypeScript and ESLint. `npm.cmd test` passed 58 tests and skipped the optional real Python sync test because a runnable interpreter was unavailable. Four new projection tests cover check-in eligibility, historical deadlines and corrections in an explicit IANA timezone, score-event ordering, and recovery status.
- The production frontend build and all 15 Playwright flows passed using temporary Edge profiles on analytics port 4183 with two workers. Tests used synthetic data and checked score filters, keyboard focus and details, responsive layouts at 360 and 420 px, reduced motion, recorded historical corrections, and all four recovery statuses. The build reported the existing bundle-size and dependency-annotation warnings.
- Native WebView2, screen-reader behavior, installer and upgrade flows, and live services were outside this validation.
