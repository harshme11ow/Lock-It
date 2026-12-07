import { localDay } from './calendar'
import { answersSchema, type Answers, type Check, type Recovery, type Workspace, instant, iso, newId, stableId, recoverySchema } from './model'
import { makeCheck, snoozeCheck } from './scheduling'
import { recordScores } from './scoring'
import { updateTask } from './tasks'
import { rememberObservation } from './coachContext'

export interface CheckInRepository {
  list(day: string): Check[]
  submit(id: string, answers: Answers, markTask: boolean): Promise<void>
}

export function openCheck(workspace: Workspace, now: number, taskId: string | null = null) {
  const day = localDay(now, workspace.preferences?.zone ?? 'UTC')
  const draft = workspace.checks.findLast((entry) => entry.day === day && entry.taskId === taskId
    && !entry.recoveryId && !entry.required && !/^(schedule|task):/.test(entry.id)
    && ['pending', 'clarify'].includes(entry.status))
  if (draft) return draft.id
  const check = makeCheck(newId(), now, day, { taskId })
  workspace.checks.push(check)
  return check.id
}

export function saveResponse(workspace: Workspace, id: string, input: Answers, followUp: string | null, now: number, options: { markTask?: boolean; correction?: string } = {}) {
  const check = workspace.checks.find((item) => item.id === id)
  if (!check || check.status === 'dismissed') throw new Error('This check-in is no longer available.')
  if (check.status === 'submitted' && !options.correction?.trim()) throw new Error('This check-in has already been submitted.')
  const answers = answersSchema.parse(input)
  if (answers.when && instant(answers.when) < now && answers.outcome === 'Rescheduled') {
    throw new Error('Choose a future time for a rescheduled action.')
  }
  check.answers = answers
  check.firstResponseAt ??= iso(now)
  if (!followUp && check.status === 'clarify') rememberObservation(workspace, id, 'Check-in clarification', check.day, now)
  if (followUp) check.clarificationAt ??= iso(now)
  check.followUp = followUp ?? ''
  check.overrideReason = options.correction?.trim() ?? ''
  check.status = followUp ? 'clarify' : 'submitted'
  check.answeredAt = followUp ? null : iso(now)
  workspace.responses.push({ id: newId(), checkId: id, at: iso(now), answers, review: followUp ?? check.overrideReason })
  if (!followUp && options.markTask && check.taskId && answers.outcome === 'Completed') {
    updateTask(workspace, check.taskId, 'Completed', now, answers.detail)
  }
  recordScores(workspace, now, { reason: followUp ? 'Check-in clarification requested' : 'Check-in resolved', checkId: id })
}

export function deferCheck(workspace: Workspace, id: string, now: number) {
  const check = workspace.checks.find((entry) => entry.id === id)
  if (check && now < instant(check.at) + check.grace * 60_000) snoozeCheck(check, now)
}

export function confirmRecovery(workspace: Workspace, input: Omit<Recovery, 'id' | 'completedAt'>, now: number) {
  if (workspace.recovery.some((entry) => entry.checkId === input.checkId)) throw new Error('A recovery action already exists for this check-in.')
  if (instant(input.due) < instant(input.start) || instant(input.start) < now) throw new Error('Set a future start and a deadline at or after it.')
  const recovery = recoverySchema.parse({ ...input, id: stableId('recovery', input.checkId), completedAt: null })
  workspace.recovery.push(recovery)
  const day = localDay(instant(recovery.due), workspace.preferences?.zone ?? 'UTC')
  workspace.checks.push(makeCheck('recovery:' + recovery.id, instant(recovery.due), day, { taskId: input.taskId, recoveryId: recovery.id }))
}
