import 'fake-indexeddb/auto'
import { execFileSync, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { confirmRecovery, saveResponse } from '../domain/checkins'
import { blankTask, defaultPreferences, emptyWorkspace, iso, newId, type Workspace } from '../domain/model'
import { applyExchange, captureSyncChanges, enrollWorkspace, preserveEditedSetupProfile, previewCounts, projectWorkspace,
  recordKey, resolveSyncConflict } from '../domain/piSync'
import { exchangeSchema, identitySchema, type RemoteRecord, type SyncIdentity, type SyncScope } from '../domain/piState'
import { checkInPath } from '../domain/notifications'
import { makeCheck } from '../domain/scheduling'
import { checkPenaltyId, recordScores } from '../domain/scoring'
import { expandRecurring, planDay, saveTask, updateTask } from '../domain/tasks'
import { exportWorkspace, indexedRepository } from '../services/database'

const day = '2026-12-07'
const morning = Date.parse(day + 'T08:00:00Z')
const midday = Date.parse(day + 'T12:00:00Z')
const afternoon = Date.parse(day + 'T14:45:00Z')
const url = 'https://pi.example.ts.net/lock-it/api/v1'
const options = { scopes: [] as [], interval: 45 }
const identity = (serverId = newId()): SyncIdentity => ({
  schema: 1, policy: 1, serverId, deviceId: newId(), deviceName: 'Test computer',
})
function workspace() {
  const data = emptyWorkspace()
  data.preferences = { ...defaultPreferences(), name: 'Casey', zone: 'UTC' }
  return data
}
function change(data: Workspace, at: number, edit: (value: Workspace) => void) {
  const old = structuredClone(data)
  edit(data)
  captureSyncChanges(old, data, at)
}

describe('local synchronization transaction', () => {
  test('restores a saved profile on a new device and preserves edits made while disconnected', () => {
    const server = workspace()
    server.preferences!.name = 'Saved profile'
    server.preferences!.planning = '07:30'
    const head = { ...projectWorkspace(server, ['core']).get('profile:profile')!, revision: 1, sequence: 1 }
    const heads = { 'profile:profile': head }
    const fresh = workspace()
    fresh.preferences!.piSetup = 'new'
    fresh.preferences!.lowMotion = true
    enrollWorkspace(fresh, identity(), url, options, heads, { core: 1 }, morning, true)
    expect(fresh.preferences).toMatchObject({ name: 'Saved profile', planning: '07:30', lowMotion: true, piSetup: 'off' })
    expect(fresh.piSync?.outbox['profile:profile']).toBeUndefined()

    const local = workspace()
    local.preferences!.piSetup = 'new'
    const edited = structuredClone(local)
    edited.preferences!.planning = '10:00'
    preserveEditedSetupProfile(local, edited)
    expect(edited.preferences!.piSetup).toBe('review')
    enrollWorkspace(edited, identity(), url, options, heads, { core: 1 }, morning, false)
    expect(edited.preferences).toMatchObject({ planning: '10:00', piSetup: 'off' })
    expect(edited.piSync?.conflicts['profile:profile']).toEqual(head)
  })

  test('migrates a local workspace, persists updates across reopen, and never exports connection metadata', async () => {
    const name = 'pi-sync-' + newId()
    const store = indexedRepository(name)
    const data = workspace()
    const task = saveTask(data, { ...blankTask(day, true), title: 'Local commitment' }, morning)
    expect(previewCounts(data, options, {})).toEqual({
      conflicts: 0, downloads: 0, matches: 0, recurringDuplicates: 0, uploads: 3,
    })
    enrollWorkspace(data, identity(), url, options, {}, {}, morning)
    await store.save('personal', 0, data)
    const { data: restarted } = await indexedRepository(name).load('personal')
    expect(restarted.tasks).toEqual(data.tasks)
    expect(restarted.piSync?.outbox['tasks:' + task.id]).toEqual(data.piSync?.outbox['tasks:' + task.id])
    expect(JSON.parse(exportWorkspace(restarted)).data.piSync).toBeNull()
    expect((await store.load('demo')).data.piSync).toBeNull()
  })

  test('projects only selected private fields and omits device-specific preferences', () => {
    const data = workspace()
    data.preferences!.ai.url = 'http://localhost:8360/'
    data.preferences!.tray = true
    const task = saveTask(data, { ...blankTask(day, true), title: 'Local task' }, morning)
    updateTask(data, task.id, 'Completed', midday, 'Check-in written detail')
    const check = makeCheck(newId(), midday, day)
    data.checks.push(check)
    saveResponse(data, check.id, { outcome: 'Completed', detail: 'Check-in written detail', result: 'Solved',
      next: 'Review again', when: '' }, null, midday)
    confirmRecovery(data, { checkId: check.id, taskId: task.id, achievable: true, obstacle: 'Private obstacle',
      action: 'Private answer', start: iso(afternoon), due: iso(afternoon + 600_000) }, midday)
    const core = JSON.stringify([...projectWorkspace(data, ['core'])])
    expect(core).not.toMatch(/Check-in written detail|Private obstacle|Private answer|localhost|tray/)
    const replies = JSON.stringify([...projectWorkspace(data, ['responses'])])
    expect(replies).toMatch(/Check-in written detail/)
    expect(replies).toMatch(/Private obstacle/)
  })

  test('uses stable recurring and recovery IDs for both local copies', () => {
    const one = workspace()
    const origin = saveTask(one, { ...blankTask(day, true), title: 'Recurring', recurrence: 'daily' }, morning)
    const two = structuredClone(one)
    expandRecurring(one, '2026-12-08', morning)
    expandRecurring(two, '2026-12-08', midday)
    expect(one.tasks).toEqual(two.tasks)
    expect(one.taskEvents).toEqual(two.taskEvents)
    const check = makeCheck('task:' + origin.id + ':' + iso(midday), midday, day)
    const setup = { checkId: check.id, taskId: origin.id, achievable: true, obstacle: 'Late',
      action: 'Retry the first problem', start: iso(afternoon), due: iso(afternoon + 600_000) }
    confirmRecovery(one, setup, morning)
    confirmRecovery(two, setup, midday)
    expect(one.recovery).toEqual(two.recovery)
  })

  test('preserves an edit made while an earlier operation is in flight', () => {
    const data = workspace()
    const task = saveTask(data, { ...blankTask(day, true), title: 'Original' }, morning)
    const device = identity()
    enrollWorkspace(data, device, url, options, {}, {}, morning)
    const key = 'tasks:' + task.id
    const sent = data.piSync!.outbox[key]
    change(data, midday, (draft) => saveTask(draft, { ...task, description: 'Later offline edit' }, midday, task.id))
    expect(data.piSync!.outbox[key].opId).toBe(sent.opId)
    const accepted = { ...sent, revision: 1, sequence: 1 }
    applyExchange(data, 'core', { ...device, cursor: 1, more: false, receipts: [
      { opId: sent.opId, status: 'accepted', record: accepted },
    ], changes: [accepted] }, midday)
    expect(data.tasks[0].description).toBe('Later offline edit')
    expect(data.piSync!.outbox[key]).toMatchObject({ baseRevision: 1, payload: { description: 'Later offline edit' } })
    expect(data.piSync!.outbox[key].opId).not.toBe(sent.opId)
  })
})

const python = process.env.LOCK_IT_TEST_PYTHON
const syncServer = process.env.LOCK_IT_TEST_PI_SERVER || 'sync-server/server.py'
interface Credential { deviceId: string; token: string }
test.skipIf(!python)('two independent clients converge through the real sync API after offline edits and a server restart', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'lock-it-sync-test-'))
  const db = join(directory, 'sync.sqlite3')
  const args = ['-IB', syncServer, '--db', db]
  const enroll = (name: string) => JSON.parse(execFileSync(python!, [...args, 'enroll', name], { encoding: 'utf8' })) as Credential
  let process: ChildProcessWithoutNullStreams | undefined
  let target = ''
  async function launch() {
    const child = spawn(python!, [...args, 'serve', '--port', '0'])
    process = child
    const print = new Promise<string>((resolve, reject) => {
      child.once('error', reject)
      child.once('exit', () => reject(new Error('Python sync server exited during startup')))
      child.stdout.once('data', (line: Buffer) => resolve(line.toString().trim()))
    })
    target = 'http://' + (await print).split(' ').at(-1) + '/api/v1'
  }
  async function stop() {
    const child = process
    process = undefined
    if (!child || child.exitCode !== null || child.signalCode !== null) return
    const done = once(child, 'exit')
    child.kill()
    await done
  }
  async function request(device: Credential, path: string, body?: object) {
    const response = await fetch(target + path, { method: body ? 'POST' : 'GET',
      headers: { Authorization: 'Bearer ' + device.token, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined })
    if (!response.ok) throw new Error('Sync HTTP ' + response.status + ' ' + await response.text())
    return response.json() as Promise<unknown>
  }
  async function pull(device: Credential, scope: SyncScope, cursor: number, items = [] as NonNullable<Workspace['piSync']>['outbox'][string][]) {
    return exchangeSchema.parse(await request(device, '/exchange', { schema: 1, policy: 1, scope, cursor, operations: items }))
  }
  async function exchange(device: Credential, data: Workspace, at: number) {
    const state = data.piSync!
    const items = Object.values(state.outbox).filter((item) => item.scope === 'core')
    const response = await pull(device, 'core', state.cursor.core ?? 0, items)
    expect(applyExchange(data, 'core', response, at)).toBe(true)
  }
  try {
    const a = enroll('Laptop storage'), b = enroll('Desktop storage')
    await launch()
    const first = workspace(), second = workspace()
    const firstTask = saveTask(first, { ...blankTask(day, true), title: 'Review circuits', due: '13:50' }, morning)
    const check = makeCheck('schedule:2026-12-07T14:00:00.000Z', Date.parse(day + 'T14:00:00Z'), day,
      { required: true, eligible: true, grace: 30 })
    check.servedAt = check.at
    planDay(first, day, morning + 1000, 'committed')
    updateTask(first, firstTask.id, 'Completed', midday, 'Locally private completion note')
    first.checks.push(check)
    recordScores(first, afternoon)
    expect(first.scores[0].value).toBe(98)
    expect(first.scoreEvents.map((event) => event.id)).toContain(checkPenaltyId(check.id))
    const firstIdentity = identitySchema.parse(await request(a, '/device'))
    enrollWorkspace(first, firstIdentity, url, options, {}, {}, afternoon)
    await exchange(a, first, afternoon)
    const secondIdentity = identitySchema.parse(await request(b, '/device'))
    const preview = await pull(b, 'core', 0)
    const heads: Record<string, RemoteRecord> = Object.fromEntries(preview.changes.map((item) =>
      [recordKey(item.kind, item.entity), item]))
    enrollWorkspace(second, secondIdentity, url, options, heads, { core: preview.cursor }, afternoon)
    expect(second.plans).toEqual(first.plans)
    expect(second.scores).toEqual(first.scores)
    expect(second.tasks[0].completionNotes).toBe('')

    await stop()
    change(first, afternoon, (data) => {
      saveResponse(data, check.id, { outcome: 'Completed', detail: 'Two circuits', result: 'Verified', next: 'Mesh',
        when: '' }, null, afternoon)
      planDay(data, '2026-12-08', afternoon, 'rest', 'Planned rest')
      confirmRecovery(data, { taskId: firstTask.id, checkId: check.id, obstacle: 'Private',
        achievable: true, action: 'One problem', start: iso(afternoon + 60_000), due: iso(afternoon + 600_000) }, afternoon)
    })
    expect(Object.keys(first.piSync!.outbox).length).toBeGreaterThan(0)
    second.notifications.push({ id: 'pending', at: check.at, group: 'Accountability', title: 'Check in',
      body: 'Try now', path: checkInPath(check.id), read: false })
    const local = indexedRepository('offline-' + newId())
    await local.save('personal', 0, first)
    const restarted = (await local.load('personal')).data
    await launch()
    await exchange(a, restarted, afternoon)
    await exchange(b, second, afternoon)
    expect(second.checks.find((item) => item.id === check.id)?.status).toBe('submitted')
    expect(second.responses).toHaveLength(0)
    expect(second.notifications).toHaveLength(0)
    expect(second.scores).toEqual(restarted.scores)
    expect(second.scores.find((score) => score.day === day)?.value).toBe(100)
    expect(second.plans.find((plan) => plan.day === '2026-12-08')?.kind).toBe('rest')
    expect(second.recovery[0]).toMatchObject({ id: restarted.recovery[0].id, action: 'Recovery action' })
    expect(second.scoreEvents.filter((item) => item.id === checkPenaltyId(check.id))).toHaveLength(1)

    change(restarted, afternoon, (data) => saveTask(data, { ...data.tasks[0], due: '15:00' }, afternoon, firstTask.id))
    change(second, afternoon, (data) => saveTask(data, { ...data.tasks[0], due: '16:00' }, afternoon, firstTask.id))
    await exchange(a, restarted, afternoon)
    await exchange(b, second, afternoon)
    const key = 'tasks:' + firstTask.id
    expect(second.piSync!.conflicts[key].payload?.due).toBe('15:00')
    expect(second.tasks[0].due).toBe('16:00')
    resolveSyncConflict(second, key, 'server', afternoon)
    expect(second.tasks[0].due).toBe('15:00')
  } finally {
    await stop()
    rmSync(directory, { recursive: true, force: true })
  }
}, 25_000)
