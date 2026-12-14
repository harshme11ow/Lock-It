import { describe, expect, it } from 'vitest'
import { accountability, heatmap, recoveryProgress, recurringDeadlines, scoreTimeline, windows } from '../domain/analytics'
import { addDays, atLocal, weekday } from '../domain/calendar'
import { blankTask, defaultPreferences, emptyWorkspace, iso } from '../domain/model'
import { makeCheck } from '../domain/scheduling'
import { excuseHistoricalCommitment, recordScores } from '../domain/scoring'
import { planDay, saveTask, updateTask } from '../domain/tasks'

const first = '2026-11-01'
const second = addDays(first, 1)
const third = addDays(first, 2)
const zone = 'America/New_York'
const at = (day: string, time: string) => atLocal(day, time, zone)

describe('read-only analytics projections', () => {
  it('keeps locked totals distinct from eligible required check-in response coverage', () => {
    const data = emptyWorkspace()
    const now = at(first, '13:00')
    data.scores.push({ day: first, value: 65, finalAt: null, committed: 4, completed: 2, missed: 1, penalty: 10, kind: 'scored' })
    const required = { required: true, eligible: true }
    data.checks.push(
      { ...makeCheck('answered', at(first, '12:40'), first, required), answeredAt: iso(now), status: 'submitted' },
      makeCheck('past-grace', at(first, '11:00'), first, required),
      makeCheck('in-grace', at(first, '12:45'), first, required),
      makeCheck('future', at(first, '17:00'), first, required),
      { ...makeCheck('runtime-gap', at(first, '10:00'), first, required), recoveredAt: iso(now) },
      { ...makeCheck('dismissed', at(first, '11:00'), first, required), status: 'dismissed' },
      makeCheck('optional', at(first, '10:00'), first, { eligible: true }),
    )
    expect(accountability(data, first, first, now)).toEqual({ completed: 2, committed: 4, answered: 1, checks: 2 })
  })

  it('uses historical task state and scored days for deadlines, and respects corrections', () => {
    const data = emptyWorkspace()
    data.preferences = { ...defaultPreferences(), zone }
    const makeSeriesTask = (day: string, seriesId?: string) => saveTask(data,
      { ...blankTask(day, true), title: 'Review notes', due: '09:00', recurrence: 'daily' }, at(day, '07:00'), undefined, seriesId)
    const original = makeSeriesTask(first)
    const next = makeSeriesTask(second, original.seriesId!)
    planDay(data, first, at(first, '08:00'), 'committed')
    planDay(data, second, at(second, '08:00'), 'committed')
    const now = at(third, '12:00')
    recordScores(data, now)
    updateTask(data, original.id, 'Completed', now)
    expect(recurringDeadlines(data, first, second)).toEqual([{ seriesId: original.seriesId, title: 'Review notes', days: 2 }])
    const { cells, observedDays } = heatmap(data, first, second)
    expect(observedDays).toBe(2)
    expect(cells[weekday(first)][9]).toMatchObject({ due: 1, missed: 1 })
    expect(windows(cells, observedDays)).toBeNull()

    excuseHistoricalCommitment(data, second, next.id, 'Deadline recorded incorrectly', now)
    expect(recurringDeadlines(data, first, second)).toEqual([])
    expect(heatmap(data, first, second).cells[weekday(second)][9].due).toBe(0)
    expect(scoreTimeline(data, second).at(-1)).toMatchObject({
      category: 'Correction', before: 0, after: null, delta: null, title: 'Review notes',
    })
  })

  it('projects score events in timestamp order and preserves unrated transitions', () => {
    const data = emptyWorkspace()
    const event = { day: first, taskId: null, checkId: null, version: 1 }
    data.scoreEvents.push(
      { ...event, id: 'later', at: iso(at(first, '10:30')), before: 100, after: 98, cause: 'Required check-in past grace period' },
      { ...event, id: 'initial', at: iso(at(first, '08:00')), before: null, after: 100, cause: 'Daily plan locked' },
    )
    expect(scoreTimeline(data, first).map(({ id, category, delta }) => [id, category, delta])).toEqual([
      ['initial', 'Other event', null], ['later', 'Deduction', -2],
    ])
    expect(data.scoreEvents[0].id).toBe('later')
  })

  it('counts recovery outcomes without marking open actions as completed or treating future deadlines as missed', () => {
    const action = { id: 'fixture', taskId: null, checkId: 'check', obstacle: 'Ran past schedule', achievable: true,
      action: 'Work one example', start: iso(at(first, '10:00')), due: iso(at(first, '11:00')) }
    expect(recoveryProgress([
      { ...action, id: 'on-time', completedAt: action.due },
      { ...action, id: 'late', completedAt: iso(at(first, '12:00')) },
      { ...action, id: 'overdue', completedAt: null },
      { ...action, id: 'upcoming', due: iso(at(first, '14:00')), completedAt: null },
    ], at(first, '13:00'))).toEqual({ onTime: 1, late: 1, pastDue: 1, upcoming: 1 })
  })
})
