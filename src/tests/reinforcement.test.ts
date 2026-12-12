import 'fake-indexeddb/auto'
import { describe, expect, test } from 'vitest'
import { atLocal } from '../domain/calendar'
import { defaultPreferences, emptyWorkspace, iso, newId, workspaceSchema, type Workspace } from '../domain/model'
import { applyExchange, enrollWorkspace, projectWorkspace } from '../domain/piSync'
import { activeDirectives, blankIntention, openOpportunity, reconcileReinforcement, recordOpportunity, respondToCue, starterDirectives, workspaceSignals } from '../domain/reinforcement'
import { assignChallenge, behavioralStats, changePhase, loadChallengeLibrary, progression } from '../domain/reinforcementReview'
import { planDay } from '../domain/tasks'
import { exportWorkspace, importWorkspace, indexedRepository } from '../services/database'

const day = '2026-12-07'
const morning = Date.parse(day + 'T07:00:00Z')
const minutes = (count: number) => count * 60_000

function workspace(): Workspace {
  const data = emptyWorkspace()
  data.preferences = { ...defaultPreferences(), name: 'Casey', zone: 'UTC' }
  Object.assign(data.reinforcement.settings, { enabled: true, reviews: [], createdAt: iso(morning - minutes(60)) })
  return data
}

function rule(data: Workspace, trigger: ReturnType<typeof blankIntention>['trigger'] = 'time') {
  const intention = { ...blankIntention(morning - minutes(60)), trigger, situation: 'I sit down', action: 'Open my priorities' }
  data.reinforcement.intentions.push(intention)
  return intention
}

describe('intention reconciliation', () => {
  test('delivers once after restart, supports explicit snooze, leaves awareness unknown, and expires', () => {
    const data = workspace()
    rule(data)
    reconcileReinforcement(data, morning)
    expect(data.notifications).toHaveLength(1)
    const restored = workspaceSchema.parse(JSON.parse(JSON.stringify(data)))
    const row = restored.reinforcement.opportunities[0]
    expect(row).toMatchObject({ status: 'scheduled', awareness: 'unknown', execution: 'unknown' })
    reconcileReinforcement(restored, morning + minutes(1))
    expect(restored.notifications).toHaveLength(1)
    respondToCue(row, 'acknowledge', morning + minutes(1))
    expect(row).toMatchObject({ status: 'acknowledged', awareness: 'unknown', execution: 'unknown' })
    respondToCue(row, 'snooze', morning + minutes(2))
    reconcileReinforcement(restored, morning + minutes(12))
    expect(restored.notifications).toHaveLength(2)
    respondToCue(row, 'dismiss', morning + minutes(14))
    reconcileReinforcement(restored, morning + minutes(35))
    expect(restored.notifications).toHaveLength(2)
    expect(row.status).toBe('dismissed')
    const fresh = workspace()
    rule(fresh)
    fresh.reinforcement.device.quiet = true
    reconcileReinforcement(fresh, morning)
    reconcileReinforcement(fresh, morning + minutes(31))
    expect(fresh.reinforcement.opportunities[0].status).toBe('expired')
    expect(fresh.notifications).toHaveLength(0)
  })

  test('limits competing event triggers, suppresses quiet/focus/rest cues, and skips missed backlog', () => {
    const data = workspace()
    rule(data, 'startup')
    rule(data, 'login')
    rule(data)
    Object.assign(data.reinforcement.settings, { limit: 1, cooldown: 0, quietUntil: '07:05' })
    reconcileReinforcement(data, morning, [{ kind: 'startup', key: 'boot' }, { kind: 'login', key: 'autostart' }])
    expect(data.reinforcement.opportunities).toHaveLength(3)
    expect(data.notifications).toHaveLength(0)
    data.sessions.push({ id: newId(), taskId: null, mode: 'Stopwatch', startedAt: iso(morning), resumedAt: iso(morning), elapsed: 0, target: 0, endedAt: null, reflection: '' })
    reconcileReinforcement(data, morning + minutes(5), [{ kind: 'startup', key: 'restart' }])
    expect(data.reinforcement.opportunities).toHaveLength(3)
    expect(data.notifications).toHaveLength(0)
    data.sessions[0].resumedAt = null
    reconcileReinforcement(data, morning + minutes(6))
    reconcileReinforcement(data, morning + minutes(7))
    expect(data.notifications).toHaveLength(1)
    const rest = workspace()
    rule(rest)
    planDay(rest, day, morning, 'rest', 'Recovery')
    reconcileReinforcement(rest, morning)
    expect(rest.notifications).toHaveLength(0)
    const missed = workspace()
    rule(missed)
    reconcileReinforcement(missed, morning + minutes(720))
    expect(missed.reinforcement.opportunities).toHaveLength(0)
  })

  test('keeps one civil occurrence across DST fallback and a timezone change', () => {
    const data = workspace()
    const intention = rule(data)
    intention.time = '01:30'
    data.preferences!.zone = 'America/New_York'
    data.reinforcement.settings.createdAt = null
    data.reinforcement.settings.quietFrom = '00:00'
    data.reinforcement.settings.quietUntil = '00:00'
    const first = atLocal('2026-11-01', '01:30', data.preferences!.zone)
    reconcileReinforcement(data, first)
    reconcileReinforcement(data, first + minutes(60))
    data.preferences!.zone = 'America/Chicago'
    reconcileReinforcement(data, atLocal('2026-11-01', '01:30', data.preferences!.zone))
    expect(data.reinforcement.opportunities).toHaveLength(1)
    expect(data.notifications).toHaveLength(1)
  })

  test('creates only real focus transition signals and schedules the four configured reviews', () => {
    const data = workspace()
    rule(data, 'focus-begin')
    const after = structuredClone(data)
    after.sessions.push({ id: newId(), taskId: null, mode: 'Stopwatch', startedAt: iso(morning), resumedAt: iso(morning), elapsed: 0, target: 0, endedAt: null, reflection: '' })
    expect(workspaceSignals(data, after).map((item) => item.kind)).toEqual(['focus-begin'])
    after.reinforcement.settings.respectFocus = false
    reconcileReinforcement(after, morning, workspaceSignals(data, after))
    expect(after.notifications).toHaveLength(1)
    const reviews = workspace()
    Object.assign(reviews.reinforcement.settings, { reviews: ['morning', 'midday', 'evening', 'weekly'], weeklyDay: 1, weekly: '19:00', limit: 6 })
    for (const time of ['07:00', '12:30', '19:00', '22:00']) reconcileReinforcement(reviews, atLocal(day, time, 'UTC'))
    expect(reviews.reinforcement.opportunities.map((item) => item.review)).toEqual(['morning', 'midday', 'weekly', 'evening'])
    expect(reviews.notifications).toHaveLength(4)
  })
})

describe('intentions records', () => {
  test('separates awareness, execution, adherence, and unknown coverage', () => {
    const data = workspace()
    const done = openOpportunity(data, rule(data), morning)
    recordOpportunity(done, 'Remembered and completed', morning)
    const late = openOpportunity(data, rule(data), morning)
    recordOpportunity(late, 'Remembered too late', morning)
    late.failure = 'Remembered too late'
    late.execution = 'not-completed'
    openOpportunity(data, rule(data), morning)
    const na = openOpportunity(data, rule(data), morning)
    recordOpportunity(na, 'Not applicable', morning)
    const stats = behavioralStats(data, day, day)
    expect(stats.awareness).toEqual({ count: 1, total: 2, value: 50 })
    expect(stats.execution.value).toBe(100)
    expect(stats.adherence.value).toBe(50)
    expect(stats.coverage).toMatchObject({ count: 2, total: 3 })
    expect(stats.reasons).toEqual([{ label: 'Remembered too late', count: 1 }])
    expect(behavioralStats(data, '2026-12-08', '2026-12-08').execution.value).toBeNull()
  })

  test('recommends a phase only on eligible reports, and advances only with approval', () => {
    const data = workspace().reinforcement
    loadChallengeLibrary(data)
    expect(data.challenges.length).toBeGreaterThan(20)
    expect(changePhase(data, '2026-12-01', 'start')).toBe(true)
    const item = data.challenges[0]
    item.frequency = 7
    for (const date of ['2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05']) expect(assignChallenge(data, item.id, date, morning)).toBe(true)
    for (const attempt of data.attempts.slice(0, 3)) Object.assign(attempt, { result: 'completed', experienced: 4, exhaustion: 3 })
    expect(progression(data, '2026-12-12').ready).toBe(false)
    expect(progression(data, '2026-12-15').ready).toBe(true)
    expect(data.training.phase).toBe(0)
    data.training.paused = true
    expect(changePhase(data, '2026-12-15', 'advance')).toBe(false)
    expect(assignChallenge(data, item.id, '2026-12-15', morning)).toBe(false)
    data.training.paused = false
    expect(changePhase(data, '2026-12-15', 'advance')).toBe(true)
    expect(changePhase(data, '2026-12-16', 'reduce')).toBe(true)
    expect(data.training.phase).toBe(0)
  })

  test('preserves legacy workspaces, private export, demo isolation, and opt-in Pi projection', async () => {
    const original = workspace()
    const legacy = { ...original, reinforcement: undefined }
    expect(workspaceSchema.parse(legacy).reinforcement.settings.enabled).toBe(false)
    starterDirectives(original.reinforcement, morning)
    starterDirectives(original.reinforcement, morning)
    expect(activeDirectives(original.reinforcement)).toHaveLength(5)
    const intention = rule(original, 'foreground')
    original.reinforcement.device.foreground = true
    original.reinforcement.device.apps[intention.id] = 'private-window.exe'
    const repo = indexedRepository('intentions-' + newId())
    await repo.save('personal', 0, original)
    expect((await repo.load('personal')).data.reinforcement).toEqual(original.reinforcement)
    expect((await repo.load('demo')).data.reinforcement.directives).toHaveLength(0)
    expect(exportWorkspace(original)).toContain('Open my priorities')
    expect(importWorkspace(exportWorkspace(original))).toMatchObject({ reinforcement: { intentions: [intention], device: { foreground: false } } })
    expect(projectWorkspace(emptyWorkspace(), ['intentions']).size).toBe(0)
    const core = projectWorkspace(original, ['core'])
    expect([...core.values()].map((row) => row.kind)).not.toContain('reinforcement')
    const outgoing = [...projectWorkspace(original, ['intentions']).values()]
    expect(JSON.stringify(outgoing)).not.toContain('private-window.exe')
    const other = workspace()
    const identity = { schema: 1 as const, policy: 1 as const, serverId: newId(), deviceId: newId(), deviceName: 'Other device' }
    enrollWorkspace(other, identity, 'https://pi.example.ts.net/api/v1', { interval: 60, scopes: ['intentions'] }, {}, {}, morning)
    other.piSync!.outbox = {}
    const changes = outgoing.map((row, index) => ({ ...row, sequence: index + 1, revision: 1 }))
    expect(applyExchange(other, 'intentions', { ...identity, receipts: [], changes, cursor: changes.length, more: false }, morning)).toBe(true)
    expect(other.reinforcement.intentions).toEqual([intention])
    expect(other.reinforcement.device.apps).toEqual({})
  })
})
