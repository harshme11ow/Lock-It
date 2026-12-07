import { addDays } from './calendar'
import { instant, iso, type Check, type Preferences, type Workspace } from './model'

export interface CoachContext {
  commitment: { title: string; deadline: string | null; criteria: string } | null
  dailyScore: number | null
  recentMisses: { day: string; count: number }[]
  recoveries: { action: string; due: string }[]
  preferences: { tone: Preferences['tone']; intensity: number }
  observations: { kind: Workspace['coachMemory'][number]['kind']; day: string }[]
}

export function coachContext(data: Workspace, check: Check): CoachContext {
  const prefs = data.preferences!
  const plan = data.plans.find((entry) => entry.day === check.day)
  const item = plan?.commitments.find((entry) => entry.taskId === check.taskId)
  const task = data.tasks.find((entry) => entry.id === check.taskId && !entry.deletedAt)
  const nextActions = data.recovery.filter((entry) => !entry.completedAt && (entry.taskId === check.taskId || entry.id === check.recoveryId))
    .sort((a, b) => instant(a.due) - instant(b.due)).slice(0, 2)
  return {
    commitment: item || task ? { title: (item?.title ?? task?.title ?? '').slice(0, 150),
      deadline: item?.dueAt ?? (task?.due ? task.day + 'T' + task.due + ' (' + prefs.zone + ')' : null),
      criteria: task?.criteria.slice(0, 500) ?? '' } : null,
    dailyScore: data.scores.find((entry) => entry.day === check.day)?.value ?? null,
    recentMisses: data.scores.filter((entry) => entry.finalAt && entry.day < check.day && entry.day >= addDays(check.day, -7) && entry.missed)
      .sort((a, b) => b.day.localeCompare(a.day)).slice(0, 3).map(({ day, missed }) => ({ day, count: missed })),
    recoveries: nextActions.map((entry) => ({ action: entry.action.slice(0, 120), due: entry.due })),
    preferences: { tone: prefs.tone, intensity: prefs.intensity },
    observations: prefs.ai.memory ? data.coachMemory.slice(-5).map(({ kind, day }) => ({ kind, day })) : [],
  }
}

// Memory can only derive from deterministic local events and never stores free text.
export function rememberObservation(data: Workspace, eventId: string, kind: Workspace['coachMemory'][number]['kind'], day: string, now: number) {
  if (!data.preferences?.ai.memory) return
  const id = kind + ':' + eventId
  if (data.coachMemory.some((entry) => entry.id === id)) return
  data.coachMemory = [...data.coachMemory, { id, kind, day, at: iso(now) }].slice(-100)
}
