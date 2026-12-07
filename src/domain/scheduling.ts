import { addDays, atLocal, fromMinutes, localDay, toMinutes, weekday } from './calendar'
import { type Check, type Preferences, type Task, type Workspace, instant, iso } from './model'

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
    answers: null, followUp: '', overrideReason: '', ...options }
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

export function liveChecks(workspace: Workspace, now: number) {
  const prefs = workspace.preferences
  if (!prefs) return
  const today = localDay(now, prefs.zone)
  const yesterday = addDays(today, -1)
  const activeIds = new Set<string>()
  const existing = new Map(workspace.checks.map((check) => [check.id, check]))
  for (const day of [yesterday, today]) {
    const plan = workspace.plans.find((entry) => entry.day === day)
    if (plan?.kind === 'rest') continue
    const taskList = workspace.tasks.filter((task) => task.day === day)
    for (const check of scheduler.occurrences(day, prefs, taskList, plan?.kind === 'committed')) {
      if (check.required && plan) {
        check.required = instant(check.at) >= instant(plan.committedAt) &&
          (!check.taskId || plan.commitments.some((entry) => entry.taskId === check.taskId))
        check.grace = plan.grace
      }
      activeIds.add(check.id)
      const prior = existing.get(check.id)
      if (prior) {
        if (!prior.eligible && prior.status === 'pending' && now <= instant(prior.at)) prior.required = check.required
      } else if (instant(check.at) >= now - check.grace * 60_000) {
        workspace.checks.push(check)
      }
    }
  }
  workspace.checks = workspace.checks.filter((check) => !/^(schedule|task):/.test(check.id)
    || activeIds.has(check.id) || check.eligible || check.status !== 'pending' || instant(check.originalAt) <= now)
  const paused = prefs.schedule.pauseUntil && now < instant(prefs.schedule.pauseUntil)
  const resting = workspace.plans.some((plan) => plan.day === today && plan.kind === 'rest')
  if (paused || resting) return
  for (const check of workspace.checks) {
    const at = instant(check.at)
    if (check.day === today && now >= at && now < at + check.grace * 60_000 && check.status === 'pending') check.eligible = true
  }
}

export function snoozeCheck(check: Check, now: number, minutes = 10) {
  if (check.status !== 'pending' || !Number.isInteger(minutes) || minutes < 1 || minutes > 60) return
  check.at = iso(Math.max(instant(check.at), now) + minutes * 60_000)
}
