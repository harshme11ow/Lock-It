import { type DailyScore, type Plan, type Task, type Workspace, instant, iso, newId } from './model'
import { penaltyDeadline } from './scheduling'
import { rememberObservation } from './coachContext'

export const policyVersion = 1
export const checkPenaltyId = (checkId: string) => 'penalty:' + checkId
export interface ScoreEngine {
  calculate(workspace: Workspace, day: string, now: number): DailyScore
}

function taskAt(workspace: Workspace, taskId: string, at: number): Task | undefined {
  const event = workspace.taskEvents.findLast((entry) => entry.taskId === taskId && instant(entry.at) <= at)
  return event?.after ?? (workspace.taskEvents.some((entry) => entry.taskId === taskId) ? undefined
    : workspace.tasks.find((task) => task.id === taskId))
}

export const scoreEngine: ScoreEngine = {
  calculate(workspace, day, now) {
    const plan = workspace.plans.find((entry) => entry.day === day)
    const base: DailyScore = {
      day, value: null, finalAt: null, completed: 0, missed: 0, committed: 0, penalty: 0, kind: 'unplanned',
    }
    if (!plan) return base
    const close = instant(plan.closedAt)
    const at = Math.min(close - 1, now)
    if (now >= close) base.finalAt = plan.closedAt
    if (plan.kind === 'rest') return { ...base, kind: 'rest' }
    const exclusions = new Set(workspace.scoreCorrections.filter((item) => item.day === day).map((item) => item.taskId))
    for (const committed of plan.commitments) {
      const task = taskAt(workspace, committed.taskId, at)
      if (task?.status === 'Excused' || exclusions.has(committed.taskId)) continue
      base.committed += 1
      if (task?.completedAt && instant(task.completedAt) <= at) base.completed += 1
      else if (instant(committed.dueAt) <= at) base.missed += 1
    }
    if (!base.committed) return { ...base, kind: 'unrated' }

    const unresolved = new Set<string>()
    for (const check of workspace.checks) {
      if (check.day !== day || !check.required || !check.eligible || check.recoveredAt) continue
      if (check.taskId && (exclusions.has(check.taskId) || taskAt(workspace, check.taskId, at)?.status === 'Excused')) continue
      if (check.answeredAt && instant(check.answeredAt) <= at) continue
      if (at >= penaltyDeadline(check)) unresolved.add(check.id)
    }
    base.penalty = Math.min(plan.penaltyCap, unresolved.size * plan.penalty)
    base.value = Math.max(0, Math.min(100, 100 - 100 * base.missed / base.committed - base.penalty))
    return { ...base, kind: 'scored' }
  },
}

interface ScoreCause { reason: string; taskId?: string; checkId?: string }

export function recordScores(workspace: Workspace, now: number, cause?: ScoreCause) {
  const known = new Map(workspace.scores.map((entry, index) => [entry.day, index]))
  for (const plan of workspace.plans) updateScore(workspace, plan, known.get(plan.day) ?? -1, now, cause)
}

export function excuseHistoricalCommitment(workspace: Workspace, day: string, taskId: string, reason: string, now: number) {
  const previous = workspace.scores.find((entry) => entry.day === day)
  const plan = workspace.plans.find((entry) => entry.day === day)
  const source = plan?.commitments.find((entry) => entry.taskId === taskId)
  if (!previous?.finalAt || plan?.kind !== 'committed' || !source) throw new Error('Choose a commitment from a finalized day.')
  if (!reason.trim()) throw new Error('A historical correction requires a reason.')
  if (workspace.scoreCorrections.some((item) => item.day === day && item.taskId === taskId)) {
    throw new Error('This commitment already has an audited correction.')
  }
  workspace.scoreCorrections.push({ id: newId(), day, taskId, at: iso(now), reason: reason.trim() })
  const corrected = scoreEngine.calculate(workspace, day, now)
  workspace.scores = workspace.scores.map((entry) => entry.day === day ? corrected : entry)
  workspace.scoreEvents.push({ id: newId(), day, at: iso(now), taskId, checkId: null, version: policyVersion,
    before: previous.value, after: corrected.value, cause: 'Historical excusal of ' + source.title + ' · ' + reason.trim() })
}

function updateScore(workspace: Workspace, plan: Plan, index: number, now: number, cause?: ScoreCause) {
  const previous: DailyScore | undefined = workspace.scores[index]
  if (previous?.finalAt) return
  const score = scoreEngine.calculate(workspace, plan.day, now)
  if (score.missed > (previous?.missed ?? 0)) rememberObservation(workspace, plan.day, 'Deadline follow-through', plan.day, now)
  if (previous?.value !== score.value || (score.finalAt && !previous?.finalAt)) {
    const check = score.penalty > (previous?.penalty ?? 0) ? workspace.checks.find((entry) =>
      entry.day === plan.day && entry.required && entry.eligible && !entry.recoveredAt && !entry.answeredAt
      && penaltyDeadline(entry) <= now) : undefined
    const missedTask = score.missed > (previous?.missed ?? 0) ? plan.commitments.find((entry) =>
      instant(entry.dueAt) <= now && !workspace.tasks.find((task) => task.id === entry.taskId)?.completedAt) : undefined
    const eventId = score.finalAt ? 'final:' + plan.day : check ? checkPenaltyId(check.id) : newId()
    if (!workspace.scoreEvents.some((event) => event.id === eventId)) workspace.scoreEvents.push({
      id: eventId, day: plan.day, at: score.finalAt ?? (check ? iso(penaltyDeadline(check)) : iso(now)),
      before: previous?.value ?? null, after: score.value, version: policyVersion,
      taskId: cause?.taskId ?? missedTask?.taskId ?? null, checkId: cause?.checkId ?? check?.id ?? null,
      cause: score.finalAt ? 'Day finalized' : cause?.reason
        ?? (check ? 'Required check-in past grace period' : missedTask ? 'Commitment deadline passed' : 'Commitment balance recalculated'),
    })
  }
  if (index < 0) workspace.scores.push(score)
  else workspace.scores[index] = score
}
