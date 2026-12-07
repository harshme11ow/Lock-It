import { addDays, atLocal, fromMinutes, localDay, toMinutes, weekday } from './calendar'
import { type Check, type Plan, type Preferences, type Task, type Workspace, instant, iso } from './model'

export interface SchedulingService {
  occurrences(day: string, prefs: Preferences, tasks: Task[], required: boolean): Check[]
}

export function wakingWindow(day: string, prefs: Preferences) {
  const schedule = prefs.schedule
  const { wake, sleep } = schedule.overrides[weekday(day)] ?? schedule
  const sleepDay = sleep <= wake ? addDays(day, 1) : day
  return [atLocal(day, wake, prefs.zone), atLocal(sleepDay, sleep, prefs.zone)] as const
}

function scheduledWithin(at: number, day: string, prefs: Preferences) {
  const [start, end] = wakingWindow(day, prefs)
  return prefs.schedule.weekdays.includes(weekday(day)) && at >= start && at < end
    && (!prefs.schedule.pauseUntil || at >= instant(prefs.schedule.pauseUntil))
}

export function makeCheck(id: string, at: number, day: string, options: Partial<Pick<Check, 'required' | 'eligible' | 'taskId' | 'recoveryId' | 'grace'>> = {}): Check {
  return { id, day, at: iso(at), originalAt: iso(at), required: false, eligible: false, taskId: null,
    recoveryId: null, grace: 30, status: 'pending', answeredAt: null, firstResponseAt: null, clarificationAt: null,
    servedAt: null, recoveredAt: null, answers: null, followUp: '', overrideReason: '', ...options }
}

export const scheduler: SchedulingService = {
  occurrences(day, prefs, tasks, required) {
    const schedule = prefs.schedule
    const window = schedule.overrides[weekday(day)] ?? schedule
    const start = toMinutes(window.wake)
    const end = toMinutes(window.sleep) + (window.sleep <= window.wake ? 1440 : 0)
    const times = schedule.mode === 'fixed' ? schedule.times.map(toMinutes).map((m) => m < start ? m + 1440 : m) : []
    if (schedule.mode === 'interval') {
      for (let m = start + schedule.interval; m < end; m += schedule.interval) times.push(m)
    }
    const instances = new Map<string, Check>()
    function add(at: number, key: string, taskId: string | null = null) {
      if (!scheduledWithin(at, day, prefs)) return
      const local = localDay(at, prefs.zone)
      const id = key + ':' + iso(at)
      instances.set(id, makeCheck(id, at, local, {
        taskId, required: required && local === day, grace: schedule.grace,
      }))
    }
    for (const time of times) {
      const date = time >= 1440 ? addDays(day, 1) : day
      add(atLocal(date, fromMinutes(time), prefs.zone), 'schedule')
    }
    for (const task of tasks) {
      if (task.day !== day || task.deletedAt || ['Excused', 'Cancelled', 'Rescheduled'].includes(task.status)) continue
      if (task.checkpoint) add(atLocal(day, task.checkpoint, prefs.zone), 'task:' + task.id, task.id)
      if (task.deadlineCheck && task.due) add(atLocal(day, task.due, prefs.zone), 'task:' + task.id, task.id)
    }
    return [...instances.values()].sort((a, b) => instant(a.at) - instant(b.at))
  },
}

export const checkRecoverableFor = 36 * 3_600_000
const heartbeatTolerance = 90_000

export interface SchedulerObservation {
  lastAt: number | null
  reopening?: boolean
}

export function schedulerWasInterrupted(now: number, { lastAt, reopening }: SchedulerObservation) {
  return reopening || lastAt === null || now < lastAt || now - lastAt > heartbeatTolerance
}

function scheduledForDay(day: string, prefs: Preferences, tasks: Task[], plan: Plan | undefined) {
  if (plan?.kind === 'rest') return []
  const policy = plan ? { ...prefs, zone: plan.zone, schedule: plan.schedule ?? prefs.schedule } : prefs
  const frozen = new Map(plan?.commitments.filter((entry) => entry.checkTimes).map((entry) => [entry.taskId, entry.checkTimes!]))
  const instances = scheduler.occurrences(day, policy, tasks.filter((task) => !frozen.has(task.id)), plan?.kind === 'committed')
  for (const [taskId, times] of frozen) {
    for (const time of times) {
      const at = instant(time)
      if (scheduledWithin(at, day, policy)) instances.push(makeCheck('task:' + taskId + ':' + time, at, day, { taskId, required: true }))
    }
  }
  if (plan) for (const check of instances) {
    check.required = check.required && instant(check.originalAt) >= instant(plan.committedAt) &&
      (!check.taskId || plan.commitments.some((entry) => entry.taskId === check.taskId))
    if (check.required) check.grace = plan.grace
  }
  return instances
}

export function liveChecks(workspace: Workspace, now: number, observation?: SchedulerObservation) {
  const prefs = workspace.preferences
  if (!prefs) return
  const today = localDay(now, prefs.zone)
  const yesterday = addDays(today, -1)
  const dates = new Set([yesterday, today])
  if (observation) {
    dates.add(addDays(today, 1))
    for (const plan of workspace.plans) {
      if (instant(plan.closedAt) >= now - checkRecoverableFor && instant(plan.committedAt) <= now) dates.add(plan.day)
    }
  }
  const previous = observation?.lastAt ?? null
  const interrupted = observation && schedulerWasInterrupted(now, observation)
  const activeIds = new Set<string>()
  const existing = new Map(workspace.checks.map((check) => [check.id, check]))
  const pausedUntil = prefs.schedule.pauseUntil ? instant(prefs.schedule.pauseUntil) : 0
  for (const day of dates) {
    const plan = workspace.plans.find((entry) => entry.day === day)
    const taskList = workspace.tasks.filter((task) => task.day === day)
    for (const check of scheduledForDay(day, prefs, taskList, plan)) {
      if (instant(check.originalAt) < pausedUntil) continue
      activeIds.add(check.id)
      const prior = existing.get(check.id)
      if (prior) {
        if (!prior.servedAt && !prior.eligible && !prior.recoveredAt && prior.status === 'pending' && now <= instant(prior.at)) {
          prior.required = check.required
          prior.grace = check.grace
        }
      } else if (instant(check.at) >= now - check.grace * 60_000) {
        workspace.checks.push(check)
        existing.set(check.id, check)
      }
    }
  }
  workspace.checks = workspace.checks.filter((check) => !/^(schedule|task):/.test(check.id)
    || activeIds.has(check.id) || check.eligible || check.status !== 'pending' || instant(check.originalAt) <= now)
  const resting = new Set(workspace.plans.filter((plan) => plan.kind === 'rest').map((plan) => plan.day))
  const closed = new Map(workspace.plans.map((plan) => [plan.day, instant(plan.closedAt)]))
  for (const check of workspace.checks) {
    const at = instant(check.at)
    if (!['pending', 'clarify'].includes(check.status) || check.recoveredAt || resting.has(check.day) || at > now) continue
    if (!check.required && !check.recoveryId && !/^(schedule|task):/.test(check.id)) continue
    const graceEnds = penaltyDeadline(check)
    const close = closed.get(check.day)
    const supportedDay = check.day === today || (close !== undefined && now < close)
      || (observation && now - at <= checkRecoverableFor)
    if (!supportedDay) continue
    const lostDelivery = !check.eligible && (at < (pausedUntil || 0)
      || (interrupted && (previous === null ? at < now - heartbeatTolerance : previous <= at)))
    const lostGrace = interrupted && now >= graceEnds && (previous === null || previous < graceEnds)
      && (check.eligible || now - at <= checkRecoverableFor)
    if (observation && (lostDelivery || lostGrace || (!check.eligible && now >= graceEnds))) {
      check.recoveredAt = iso(now)
      continue
    }
    if (check.status === 'pending' && now < graceEnds && (close === undefined || now < close) && now >= pausedUntil) {
      check.eligible = true
      check.servedAt ??= iso(now)
    }
  }
}

export function penaltyDeadline(check: Check) {
  return Math.max(instant(check.at), check.clarificationAt ? instant(check.clarificationAt) : 0) + check.grace * 60_000
}

export function nextActionableCheck(checks: Check[], now: number) {
  const active = checks.filter((entry) => entry.status === 'pending' || entry.status === 'clarify')
    .sort((a, b) => instant(a.at) - instant(b.at))
  return active.find((entry) => !entry.recoveredAt && instant(entry.at) <= now && now < penaltyDeadline(entry))
    ?? active.find((entry) => instant(entry.at) >= now)
    ?? active.findLast((entry) => now - instant(entry.at) <= checkRecoverableFor)
}

export function snoozeCheck(check: Check, now: number, minutes = 10) {
  if (check.status !== 'pending' || !Number.isInteger(minutes) || minutes < 1 || minutes > 60) return
  check.at = iso(Math.max(instant(check.at), now) + minutes * 60_000)
  check.eligible = false
  check.servedAt = null
}
