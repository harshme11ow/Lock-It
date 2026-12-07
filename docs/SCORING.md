# Accountability and scoring

Locking a daily plan captures scored task IDs, their display titles, UTC deadlines, the local day boundary, timezone, and penalty policy. Tasks added after locking can still be completed and counted in task statistics.

```text
score = clamp(100 - 100 × overdue-incomplete / eligible-commitments - check-in-points, 0, 100)
```

Commitments have equal weight. An end-of-day task becomes due at the final instant of the local day. A late completion before day close restores its commitment credit. Excused commitments are removed from the denominator and their own check-in deductions. Cancellation and ordinary rescheduling leave a locked obligation on the original day. Rest days and plans with zero scored commitments are unrated.

Required check-ins earn at most one deduction per occurrence. Defaults are two points per check-in with a ten-point daily cap. There is a configurable grace period and additional clarification time after an inadequate response. Only check-ins surfaced while Lock It can present them are eligible for deductions. If a runtime gap spans delivery or the end of a still-active grace window, the check-in becomes a recovered item without a new deduction. A deduction already assessed while the app was running remains until the user resolves it. Completing a response late before day close can restore the deduction. New locked plans capture their own timezone, schedule, and task check-in instants.

Score changes store IDs, before and after values, a reason, a policy version, and the task or check-in when it can be identified. The day closes at its snapshotted next local midnight. Score History in the daily debrief shows finalized events and allows an explicit historical excusal with a recorded reason. Reviewing a response never changes a score through an AI verdict. Recovery actions are measured separately.
