import { addDays, localDay } from './calendar'
import { instant, iso, type Check, type Preferences, type Workspace } from './model'

export interface CoachContext {
  commitment: { title: string; deadline: string | null; criteria: string } | null
  dailyScore: number | null
  recentMisses: { day: string; count: number }[]
  recoveries: { action: string; due: string }[]
  previousCheckIns?: { day: string; outcome: NonNullable<Check['answers']>['outcome'] }[]
  completedRecoveries?: { day: string }[]
  preferences: { tone: Preferences['tone']; intensity: number }
  observations: { kind: Workspace['coachMemory'][number]['kind']; day: string }[]
}

export function coachContext(data: Workspace, check: Check): CoachContext {
  const prefs = data.preferences!
  const plan = data.plans.find((entry) => entry.day === check.day)
  const item = plan?.commitments.find((entry) => entry.taskId === check.taskId)
  const task = data.tasks.find((entry) => entry.id === check.taskId && !entry.deletedAt)
  const sameTask = (entry: { taskId: Check['taskId'] }) => check.taskId !== null && entry.taskId === check.taskId
  const relatedRecovery = data.recovery.filter((entry) => sameTask(entry) || entry.id === check.recoveryId)
  const nextActions = relatedRecovery.filter((entry) => !entry.completedAt)
    .sort((a, b) => instant(a.due) - instant(b.due)).slice(0, 2)
  const previousCheckIns = data.checks.filter((entry) => sameTask(entry) && entry.status === 'submitted'
    && entry.answers && instant(entry.at) < instant(check.at))
    .sort((a, b) => instant(b.at) - instant(a.at)).slice(0, 2)
    .map((entry) => ({ day: entry.day, outcome: entry.answers!.outcome }))
  const completedRecoveries = relatedRecovery.filter((entry) => entry.completedAt && instant(entry.completedAt) < instant(check.at))
    .sort((a, b) => instant(b.completedAt!) - instant(a.completedAt!)).slice(0, 2)
    .map((entry) => ({ day: localDay(instant(entry.completedAt!), prefs.zone) }))
  // Keep distinct recent signals in the prompt even when one event kind repeats frequently.
  const observations = new Map<string, CoachContext['observations'][number]>()
  if (prefs.ai.memory) {
    const recent = data.coachMemory.filter(({ day }) => day >= addDays(check.day, -30) && day <= check.day)
      .sort((a, b) => instant(b.at) - instant(a.at))
    for (const { kind, day } of recent) {
      const key = kind + ':' + day
      if (!observations.has(key)) observations.set(key, { kind, day })
      if (observations.size === 5) break
    }
  }
  return {
    commitment: item || task ? { title: (item?.title ?? task?.title ?? '').slice(0, 150),
      deadline: item?.dueAt ?? (task?.due ? task.day + 'T' + task.due + ' (' + prefs.zone + ')' : null),
      criteria: task?.criteria.slice(0, 500) ?? '' } : null,
    dailyScore: data.scores.find((entry) => entry.day === check.day)?.value ?? null,
    recentMisses: data.scores.filter((entry) => entry.finalAt && entry.day < check.day && entry.day >= addDays(check.day, -7) && entry.missed)
      .sort((a, b) => b.day.localeCompare(a.day)).slice(0, 3).map(({ day, missed }) => ({ day, count: missed })),
    recoveries: nextActions.map((entry) => ({ action: entry.action.slice(0, 120), due: entry.due })),
    previousCheckIns, completedRecoveries,
    preferences: { tone: prefs.tone, intensity: prefs.intensity },
    observations: [...observations.values()],
  }
}

// Memory can only derive from deterministic local events and never stores free text.
export function rememberObservation(data: Workspace, eventId: string, kind: Workspace['coachMemory'][number]['kind'], day: string, now: number) {
  if (!data.preferences?.ai.memory) return
  const id = kind + ':' + eventId
  if (data.coachMemory.some((entry) => entry.id === id)) return
  data.coachMemory = [...data.coachMemory, { id, kind, day, at: iso(now) }].slice(-100)
}
