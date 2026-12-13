# Implementation plan
1. Foundation: workspace, shell, onboarding, model validation, persistent browser preview and native SQLite.
2. Core: task planning, daily snapshot, check-in schedule and responses, score events and recovery.
3. Coaching: deterministic review, Ollama adapter, debrief.
4. Personal tools: dashboard, analytics, focus and private wellness records.
5. Optional online: authorized social summaries, relationships, goals and incremental sync.
6. Hardening: offline, persistence, accessibility, packaging, and distribution verification.

## Next milestones

The application scope below builds on the 0.4.0 implementation at `83c108b`. Read [release consolidation](RELEASE_0.4.0.md) for completed release tests and remaining gates.

1. **Complete manual release acceptance.** The pinned installer and isolated fresh and upgrade paths passed. Verify actual Windows sleep/wake, sign-in, toast activation and foreground consent. Use the recorded commit, results, and artifact digest for publication review. Obtain approval before pushing a release tag or publishing.
2. **Two-device sync.** In parallel with desktop QA, test legacy capability, outbox retry, recovery and conflicts locally. Then use two isolated Windows clients with a staged service to verify consistent plans, scores and preferred reminders. Audit HarshyPi service health and capacity before any approved deployment.
3. **Coaching and analytics.** Develop deterministic evaluation fixtures and synthetic Ollama benchmarks alongside read-only timeline and recovery presentation. Integrate only after shared model, migration or scoring decisions have landed. Hosted Supabase two-account acceptance and native iOS remain separate milestones.
