import { describe, expect, it } from 'vitest'
import { addDays, atLocal, localDay, localTime } from '../domain/calendar'
import { confirmRecovery, openCheck, saveResponse } from '../domain/checkins'
import { blankTask, defaultPreferences, emptyWorkspace, iso, type Answers } from '../domain/model'
import { liveChecks, makeCheck, scheduler, schedulerWasInterrupted, snoozeCheck } from '../domain/scheduling'
import { nativeBatch, queueNotifications, validNotificationPath } from '../domain/notifications'
import { excuseHistoricalCommitment, recordScores, scoreEngine } from '../domain/scoring'
import { expandRecurring, planDay, saveTask, taskDisplayStatus, updateTask } from '../domain/tasks'
import { evaluateRules } from '../services/ai'

const day = '2026-12-06'
const zone = 'America/New_York'
const clock = (time: string, date = day) => atLocal(date, time, zone)
function workspace() {
  return { ...emptyWorkspace(), preferences: { ...defaultPreferences(), name: 'Test', zone } }
}
function locked(count: number, done: number, fixed?: string[]) {
  const data = workspace()
  if (fixed) data.preferences.schedule = { ...data.preferences.schedule, mode: 'fixed', times: fixed }
  for (let index = 0; index < count; index += 1) {
    saveTask(data, { ...blankTask(day, true), title: 'Task ' + index, due: '12:00' }, clock('08:30'))
  }
  planDay(data, day, clock('09:00'), 'committed')
  data.tasks.slice(0, done).forEach((task) => updateTask(data, task.id, 'Completed', clock('09:30')))
  return data
}

describe('daily scoring', () => {
  it.each([[5, 4, 80], [10, 9, 90], [5, 5, 100], [5, 0, 0]])('rates %i commitments with %i done', (total, done, expected) => {
    expect(scoreEngine.calculate(locked(total, done), day, clock('12:01')).value).toBe(expected)
  })
  it('does not miss future tasks or give credit to an unrated or rest day', () => {
    expect(scoreEngine.calculate(locked(5, 0), day, clock('11:59'))).toMatchObject({ value: 100, missed: 0 })
    expect(scoreEngine.calculate(locked(0, 0), day, clock('12:01'))).toMatchObject({ value: null, kind: 'unrated' })
    const rest = workspace()
    planDay(rest, day, clock('08:00'), 'rest')
    expect(scoreEngine.calculate(rest, day, clock('12:00'))).toMatchObject({ value: null, kind: 'rest' })
  })
  it('caps check-in deductions, deduplicates identifiers, and ignores unserved check-ins', () => {
    const data = locked(5, 5)
    const make = (id: string, eligible = true) => makeCheck(id, clock('11:00'), day, { required: true, eligible })
    data.checks = [make('a'), make('a'), make('b', false)]
    expect(scoreEngine.calculate(data, day, clock('11:31')).penalty).toBe(2)
    data.checks.push(...Array.from({ length: 9 }, (_, index) => make('check-' + index)))
    expect(scoreEngine.calculate(data, day, clock('11:31')).value).toBe(90)
  })
  it('keeps the locked deadline, records restoration, and freezes the finalized result', () => {
    const data = locked(5, 4)
    const task = data.tasks[4]
    saveTask(data, { ...task, due: '14:00' }, clock('11:00'), task.id)
    saveTask(data, { ...blankTask(day, true), title: 'New reminder', due: '09:00' }, clock('11:15'))
    recordScores(data, clock('12:01'))
    expect(data.scores[0]).toMatchObject({ value: 80, committed: 5, missed: 1 })
    updateTask(data, task.id, 'Completed', clock('13:00'), 'Followed through')
    expect(data.scores[0].value).toBe(100)
    recordScores(data, clock('00:01', addDays(day, 1)))
    updateTask(data, task.id, 'Planned', clock('00:05', addDays(day, 1)))
    expect(data.scores[0].value).toBe(100)
    expect(data.scoreEvents.map((entry) => entry.after)).toEqual([100, 80, 100, 100])
    expect(data.scoreEvents.at(-1)?.cause).toBe('Day finalized')
  })
  it('excuses a commitment and its check-in with an audited reason', () => {
    const data = locked(5, 4)
    const task = data.tasks[4]
    data.checks.push(makeCheck('excused', clock('12:00'), day, { taskId: task.id, required: true, eligible: true }))
    expect(() => updateTask(data, task.id, 'Excused', clock('13:00'))).toThrow()
    updateTask(data, task.id, 'Excused', clock('13:00'), 'Illness')
    expect(data.scores[0]).toMatchObject({ value: 100, committed: 4, penalty: 0 })
    expect(data.taskEvents.at(-1)?.reason).toBe('Illness')
  })
  it('applies a finalized correction without rewriting the original score events', () => {
    const data = locked(5, 4)
    recordScores(data, clock('00:01', addDays(day, 1)))
    expect(data.scores[0].value).toBe(80)
    const ledger = structuredClone(data.scoreEvents)
    excuseHistoricalCommitment(data, day, data.tasks[4].id, 'Lab closure', clock('09:00', addDays(day, 1)))
    expect(data.scores[0]).toMatchObject({ value: 100, committed: 4, missed: 0 })
    expect(data.scoreEvents.slice(0, -1)).toEqual(ledger)
    expect(data.scoreEvents.at(-1)).toMatchObject({ before: 80, after: 100, cause: expect.stringContaining('Lab closure') })
  })
  it('keeps a committed snapshot when an exceptional rest day is confirmed', () => {
    const data = locked(5, 4)
    planDay(data, day, clock('13:00'), 'rest', 'Illness')
    expect(data.scores[0]).toMatchObject({ value: null, kind: 'rest' })
    expect(data.plans[0].commitments).toHaveLength(5)
    expect(data.scoreEvents.at(-1)?.cause).toBe('Rest day recorded')
  })
})

describe('task and review workflow', () => {
  it('reschedules with an audited original, completes with timestamp, and soft deletes', () => {
    const data = workspace()
    const task = saveTask(data, { ...blankTask(day, true), title: 'Circuit analysis', due: '11:00' }, clock('09:00'))
    expect(taskDisplayStatus(task, data, clock('12:00'))).toBe('Overdue')
    const moved = saveTask(data, { ...task, day: addDays(day, 1) }, clock('12:00'), task.id)
    expect(data.tasks[0].status).toBe('Rescheduled')
    updateTask(data, moved.id, 'Completed', clock('12:01'), 'Worked two examples')
    expect(data.tasks[1].completedAt).toBe(iso(clock('12:01')))
    updateTask(data, moved.id, 'Cancelled', clock('12:02'), 'Deleted', true)
    expect(data.tasks[1].deletedAt).toBeTruthy()
    expect(data.taskEvents.map((event) => event.kind)).toEqual(['created', 'rescheduled', 'created', 'completed', 'deleted'])
  })
  it('materializes weekday recurrence across the weekend without duplicates', () => {
    const data = workspace()
    const day = '2026-12-04'
    saveTask(data, { ...blankTask(day, true), title: 'Practice problems', recurrence: 'weekdays' }, clock('09:00', day))
    expandRecurring(data, '2026-12-09', clock('08:30', '2026-12-07'))
    expandRecurring(data, '2026-12-09', clock('08:30', '2026-12-07'))
    expect(data.tasks.map((task) => task.day)).toEqual(['2026-12-04', '2026-12-07', '2026-12-08', '2026-12-09'])
  })
  it('gives clarification time and restores the provisionally deducted points', () => {
    const data = locked(3, 3)
    data.checks.push(makeCheck('response', clock('10:00'), day, { required: true, eligible: true }))
    const reply: Answers = { outcome: 'Completed', detail: 'Yeah I did it.', result: '', next: '', when: '' }
    const initial = evaluateRules(reply, data.preferences)
    saveResponse(data, 'response', reply, initial.followUpQuestion, clock('10:15'))
    expect(scoreEngine.calculate(data, day, clock('10:40')).value).toBe(100)
    recordScores(data, clock('10:46'))
    expect(data.scores[0].value).toBe(98)
    saveResponse(data, 'response', { ...reply, detail: 'Solved two nodal circuits', result: 'Verified both currents', next: 'Practice mesh analysis' }, null, clock('11:00'))
    expect(data.scores[0].value).toBe(100)
    expect(data.responses).toHaveLength(2)
  })
  it('creates one user-confirmed recovery plan without adding scored credit', () => {
    const data = locked(5, 4)
    const check = makeCheck('missed', clock('11:00'), day)
    data.checks.push(check)
    const input = { taskId: data.tasks[4].id, checkId: check.id, obstacle: 'Unexpected lab meeting', achievable: true,
      action: 'Solve the first problem', start: iso(clock('13:00')), due: iso(clock('13:30')) }
    confirmRecovery(data, input, clock('12:05'))
    expect(() => confirmRecovery(data, input, clock('12:06'))).toThrow()
    expect(data.checks.at(-1)?.required).toBe(false)
    expect(scoreEngine.calculate(data, day, clock('13:15')).value).toBe(80)
  })
  it('reopens an unfinished manual check-in without notifying the user about an action they just started', () => {
    const data = locked(1, 1)
    const now = clock('09:45')
    const first = openCheck(data, now, data.tasks[0].id)
    expect(openCheck(data, now + 10, data.tasks[0].id)).toBe(first)
    liveChecks(data, now, { lastAt: now - 1000 })
    expect(data.checks.find((item) => item.id === first)).toMatchObject({ eligible: false, servedAt: null })
  })
})

describe('calendar scheduling', () => {
  it('resolves DST gaps forward and overlaps to the earlier instant', () => {
    expect(iso(clock('02:30', '2026-03-08'))).toBe('2026-03-08T07:30:00.000Z')
    expect(iso(clock('01:30', '2026-11-01'))).toBe('2026-11-01T05:30:00.000Z')
    expect(clock('00:00', '2026-03-09') - clock('00:00', '2026-03-08')).toBe(23 * 3_600_000)
    expect(clock('00:00', '2026-11-02') - clock('00:00', '2026-11-01')).toBe(25 * 3_600_000)
    expect(localDay(clock('23:59'), 'Asia/Kolkata')).toBe(addDays(day, 1))
  })
  it('supports interval and overnight quiet hours, weekday overrides and pause', () => {
    const { preferences: prefs } = workspace()
    prefs.schedule = { ...prefs.schedule, wake: '20:00', sleep: '03:00', interval: 120 }
    const checks = scheduler.occurrences(day, prefs, [], true)
    expect(checks.map((check) => localTime(Date.parse(check.at), zone))).toEqual(['22:00', '00:00', '02:00'])
    expect(checks.map((check) => check.required)).toEqual([true, false, false])
    prefs.schedule.overrides['0'] = { wake: '08:00', sleep: '09:00' }
    prefs.schedule.mode = 'fixed'; prefs.schedule.times = ['07:00', '08:30', '23:00', '08:30']
    expect(scheduler.occurrences(day, prefs, [], true)).toHaveLength(1)
    prefs.schedule.pauseUntil = iso(clock('09:00'))
    expect(scheduler.occurrences(day, prefs, [], true)).toHaveLength(0)
  })
  it('recovers resumed windows and retains snooze without penalizing an unserved interval', () => {
    const data = locked(2, 2, ['10:00', '11:00', '12:00'])
    liveChecks(data, clock('11:10'))
    expect(data.checks.map((check) => check.eligible)).toEqual([true, false])
    snoozeCheck(data.checks[0], clock('11:10'))
    expect(data.checks[0].at).toBe(iso(clock('11:20')))
    liveChecks(data, clock('11:21'))
    expect(data.checks).toHaveLength(2)
    expect(scoreEngine.calculate(data, day, clock('11:49')).value).toBe(100)
    expect(scoreEngine.calculate(data, day, clock('11:50')).value).toBe(98)
  })
  it('reopens persisted occurrences after a sleep gap, caps reminders and keeps the score intact', () => {
    const data = locked(2, 2, ['10:00', '11:00', '12:00'])
    liveChecks(data, clock('09:59'), { lastAt: clock('09:58') })
    const first = data.checks.find((entry) => entry.at === iso(clock('10:00')))!
    liveChecks(data, clock('10:00'), { lastAt: clock('09:59') })
    expect(first.eligible).toBe(true)
    const restored = JSON.parse(JSON.stringify(data)) as typeof data
    const resume = clock('12:05')
    liveChecks(restored, resume, { lastAt: clock('10:01'), reopening: true })
    recordScores(restored, resume)
    queueNotifications(restored, resume)
    queueNotifications(restored, resume)
    expect(restored.checks.find((entry) => entry.id === first.id)?.recoveredAt).toBe(iso(resume))
    expect(restored.notifications.filter((entry) => entry.id.startsWith('reopened:'))).toHaveLength(1)
    expect(nativeBatch(restored.notifications, resume).length).toBeLessThanOrEqual(2)
    expect(restored.scores[0]).toMatchObject({ value: 100, penalty: 0 })
  })
  it('preserves a deduction earned before downtime and never reapplies it after midnight', () => {
    const data = locked(2, 2, ['10:00'])
    liveChecks(data, clock('10:00'), { lastAt: clock('09:59') })
    const lapse = clock('10:31')
    liveChecks(data, lapse, { lastAt: clock('10:30') })
    recordScores(data, lapse)
    const midnight = clock('00:03', addDays(day, 1))
    liveChecks(data, midnight, { lastAt: lapse, reopening: true })
    recordScores(data, midnight)
    recordScores(data, midnight + 100)
    expect(data.scores[0]).toMatchObject({ value: 98, penalty: 2, finalAt: iso(clock('00:00', addDays(day, 1))) })
    expect(data.scoreEvents.filter((event) => event.before === 100 && event.after === 98)).toHaveLength(1)
  })
  it('reconciles the missed grace before a first action can finalize the day after downtime', () => {
    const data = locked(1, 1, ['10:00'])
    const lastAt = clock('10:01')
    liveChecks(data, lastAt, { lastAt: clock('10:00') })
    const resumed = clock('08:10', addDays(day, 1))
    const observation = { lastAt }
    expect(schedulerWasInterrupted(resumed, observation)).toBe(true)
    liveChecks(data, resumed, observation)
    updateTask(data, data.tasks[0].id, 'Completed', resumed, 'Updated notes after resume')
    expect(data.scores[0]).toMatchObject({ value: 100, penalty: 0, finalAt: iso(clock('00:00', addDays(day, 1))) })
    expect(data.scoreEvents.some((event) => event?.after === 98)).toBe(false)
  })
  it('keeps a committed day on its original timezone and ignores later reminder edits', () => {
    const data = locked(1, 1, ['10:00'])
    const at = clock('09:58')
    liveChecks(data, at, { lastAt: clock('09:57') })
    const id = data.checks.find((entry) => entry.at === iso(clock('10:00')))!.id
    data.preferences.zone = 'America/Los_Angeles'
    data.preferences.schedule.times = ['16:00']
    liveChecks(data, clock('10:00'), { lastAt: clock('09:59') })
    const checks = data.checks.filter((entry) => entry.day === day && entry.required)
    expect(checks).toHaveLength(1)
    expect(checks[0]).toMatchObject({ id, at: iso(clock('10:00')), eligible: true })
    expect(validNotificationPath('/check-ins?id=' + encodeURIComponent(id))).toBe(true)
    expect(validNotificationPath('/check-ins?id=a&unsafe=true')).toBe(false)
  })
})
