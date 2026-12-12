# Implementation plan
1. Foundation: workspace, shell, onboarding, model validation, persistent browser preview and native SQLite.
2. Core: task planning, daily snapshot, check-in schedule and responses, score events and recovery.
3. Coaching: deterministic review, Ollama adapter, debrief.
4. Personal tools: dashboard, analytics, focus and private wellness records.
5. Optional online: authorized social summaries, relationships, goals and incremental sync.
6. Hardening: offline, persistence, accessibility, packaging, and distribution verification.

## Next milestones

1. **Release acceptance.** Verify isolated Windows fresh and upgrade paths, sleep/wake, actual sign-in, toast activation and foreground consent. Attach a commit, test outputs, version and digest to the release candidate. Obtain approval before pushing or publishing.
2. **Two-device sync.** In parallel with desktop QA, test legacy capability, outbox retry, recovery and conflicts locally. Then use two isolated Windows clients with a staged service to verify consistent plans, scores and preferred reminders. Audit HarshyPi service health and capacity before any approved deployment.
3. **Coaching and analytics.** Develop deterministic evaluation fixtures and synthetic Ollama benchmarks alongside read-only timeline and recovery presentation. Integrate only after shared model, migration or scoring decisions have landed. Hosted Supabase two-account acceptance and native iOS remain separate milestones.
