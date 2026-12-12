import { z } from 'zod'
import { defaultPreferences, iso, newId, workspaceSchema, type Workspace } from './model'
import { scoreEngine } from './scoring'
import { checkInPath } from './notifications'
import { emptyReinforcement, reinforcementRecordSchema, type Reinforcement } from './reinforcementModel'
import { syncScopes, type EntityRecord, type PiSyncState, type RemoteRecord, type SyncExchange,
  type SyncIdentity, type SyncKind, type SyncOperation, type SyncOptions, type SyncScope } from './piState'

const shape = workspaceSchema.shape
const profile = shape.preferences.unwrap().pick({
  name: true, zone: true, schedule: true, planning: true, tone: true, intensity: true,
  penalty: true, penaltyCap: true, defaultScored: true,
})
const check = shape.checks.element
const task = shape.tasks.element.omit({ completionNotes: true })
const taskEvent = shape.taskEvents.element.omit({ reason: true }).extend({ before: task.nullable(), after: task })
const recovery = shape.recovery.element.omit({ obstacle: true, action: true })
const collections = {
  tasks: shape.tasks.element, taskEvents: shape.taskEvents.element, templates: shape.templates.element,
  plans: shape.plans.element, responses: shape.responses.element, recovery: shape.recovery.element,
  scoreEvents: shape.scoreEvents.element, scoreCorrections: shape.scoreCorrections.unwrap().element,
  sessions: shape.sessions.element, coachMemory: shape.coachMemory.unwrap().element, debriefs: shape.debriefs.element,
  wellness: shape.wellness.element,
}
export const wireSchemas = {
  ...collections, profile, coordination: z.object({ deviceId: z.uuid().nullable() }),
  tasks: task, taskEvents: taskEvent, recovery,
  taskNotes: shape.tasks.element.pick({ id: true, completionNotes: true }),
  eventNotes: shape.taskEvents.element.pick({ id: true, reason: true }),
  recoveryText: shape.recovery.element.pick({ id: true, obstacle: true, action: true }),
  checks: check.omit({ answers: true, followUp: true, overrideReason: true, chat: true }),
  checkText: check.pick({ id: true, answers: true, followUp: true, overrideReason: true }),
  checkChat: z.object({ id: check.shape.id, chat: check.shape.chat.unwrap() }),
  reinforcement: reinforcementRecordSchema,
}

const optionalScopes = {
  checkText: 'responses', responses: 'responses', checkChat: 'chat', coachMemory: 'memory', debriefs: 'chat',
  taskNotes: 'responses', eventNotes: 'responses', recoveryText: 'responses',
  reinforcement: 'intentions',
} as const
const wellnessScopes = { Meal: 'meal', Hydration: 'hydration', Workout: 'workout', Sleep: 'sleep', 'Rest day': 'wellness' } as const
const deletable = new Set<SyncKind>(['templates', 'checks', 'checkText', 'checkChat', 'taskNotes', 'eventNotes',
  'recoveryText', 'coachMemory', 'debriefs', 'wellness'])
const defaultRecoveryAction = 'Recovery action'
const reinforcementDefaults = emptyReinforcement()
type Payload = EntityRecord['payload']
export const recordKey = (kind: SyncKind, entity: string) => kind + ':' + entity

function scopeFor(kind: SyncKind, payload: Payload): SyncScope {
  if (kind === 'wellness') return wellnessScopes[collections.wellness.parse(payload).kind]
  return Object.hasOwn(optionalScopes, kind) ? optionalScopes[kind as keyof typeof optionalScopes] : 'core'
}

function identifier(kind: SyncKind, payload: NonNullable<Payload>): string {
  if (kind === 'profile' || kind === 'coordination') return kind
  if (kind === 'reinforcement') {
    const record = reinforcementRecordSchema.parse(payload)
    return `${record.collection}:${record.value.id}`
  }
  return String(kind === 'plans' || kind === 'debriefs' ? payload.day : payload.id)
}

export function validateRecord<T extends EntityRecord>(record: T): T {
  if (!record.payload) {
    if (!deletable.has(record.kind)) throw new Error('The server returned a deletion for protected workspace history.')
    if (record.kind === 'wellness' ? record.scope === 'core' || ['responses', 'chat', 'memory'].includes(record.scope)
      : scopeFor(record.kind, null) !== record.scope) throw new Error('The server returned an invalid scope.')
    return record
  }
  const payload = wireSchemas[record.kind].parse(record.payload)
  if (identifier(record.kind, payload) !== record.entity || scopeFor(record.kind, payload) !== record.scope ||
    (record.kind === 'sessions' && !('endedAt' in payload && payload.endedAt))) {
    throw new Error('The server returned an invalid workspace record.')
  }
  return { ...record, payload }
}

export function selectedScopes(options: SyncOptions): SyncScope[] {
  return syncScopes.filter((scope) => scope === 'core' || options.scopes.includes(scope))
}

export function projectWorkspace(data: Workspace, scopes: SyncScope[]): Map<string, EntityRecord> {
  const records = new Map<string, EntityRecord>()
  function add(kind: SyncKind, payload: NonNullable<Payload>) {
    const scope = scopeFor(kind, payload)
    if (!scopes.includes(scope)) return
    const entity = identifier(kind, payload)
    records.set(recordKey(kind, entity), { scope, kind, entity, payload })
  }
  if (data.preferences) add('profile', profile.parse(data.preferences))
  if (data.piSync?.preferredReminder) add('coordination', { deviceId: data.piSync.preferredReminder })
  if (scopes.includes('intentions')) {
    const shared = data.reinforcement
    for (const collection of ['directives', 'intentions', 'opportunities', 'reviews', 'challenges', 'attempts'] as const) {
      for (const value of shared[collection]) add('reinforcement', { collection, value })
    }
    for (const collection of ['settings', 'training'] as const) {
      const key = recordKey('reinforcement', `${collection}:${collection}`)
      const state = data.piSync
      if (state?.heads[key] || state?.outbox[key] || !equal(shared[collection], reinforcementDefaults[collection])) {
        add('reinforcement', { collection, value: shared[collection] })
      }
    }
  }
  for (const kind of Object.keys(collections) as (keyof typeof collections)[]) {
    if (kind === 'wellness' ? !scopes.some((scope) => Object.values(wellnessScopes).some((item) => item === scope))
      : !scopes.includes(scopeFor(kind, null))) continue
    for (const item of data[kind]) {
      if (kind === 'sessions' && !('endedAt' in item && item.endedAt)) continue
      add(kind, wireSchemas[kind].parse(item))
    }
  }
  for (const item of data.checks) {
    add('checks', wireSchemas.checks.parse(item))
    if (item.answers || item.followUp || item.overrideReason) add('checkText', wireSchemas.checkText.parse(item))
    if (item.chat) add('checkChat', { id: item.id, chat: item.chat })
  }
  if (scopes.includes('responses')) {
    for (const item of data.tasks) if (item.completionNotes) add('taskNotes', wireSchemas.taskNotes.parse(item))
    for (const item of data.taskEvents) if (item.reason) add('eventNotes', wireSchemas.eventNotes.parse(item))
    for (const item of data.recovery) if (item.obstacle || item.action !== defaultRecoveryAction) {
      add('recoveryText', wireSchemas.recoveryText.parse(item))
    }
  }
  return records
}

function equal(left: unknown, right: unknown): boolean {
  if (left === right) return true
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false
  if (Array.isArray(left)) return Array.isArray(right) && left.length === right.length && left.every((item, i) => equal(item, right[i]))
  if (Array.isArray(right)) return false
  const a = left as Record<string, unknown>, b = right as Record<string, unknown>
  return Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((key) => Object.hasOwn(b, key) && equal(a[key], b[key]))
}

export function preserveEditedSetupProfile(before: Workspace, after: Workspace) {
  const previous = before.preferences, current = after.preferences
  if (previous?.piSetup === 'new' && current?.piSetup === 'new' && !equal(profile.parse(previous), profile.parse(current))) {
    current.piSetup = 'review'
  }
}

function operation(state: PiSyncState, item: EntityRecord, now: number, resolution = false): SyncOperation {
  return { ...item, opId: newId(), deviceId: state.deviceId, schema: 1, timestamp: iso(now), resolution,
    baseRevision: state.heads[recordKey(item.kind, item.entity)]?.revision ?? 0, operation: item.payload ? 'put' : 'delete' }
}

type Collection = keyof typeof collections
function applyPrivate(data: Workspace, kind: SyncKind, entity: string) {
  const state = data.piSync
  if (!state) return
  const key = recordKey(kind, entity)
  const known = state.heads[key]
  if (known && selectedScopes(state).includes(known.scope) && !state.outbox[key] && !state.conflicts[key]) applyRecord(data, known)
}

function upsert<T extends { id: string }>(rows: T[], value: T) {
  const index = rows.findIndex((row) => row.id === value.id)
  if (index === -1) rows.push(value)
  else rows[index] = value
}

function applyReinforcement(data: Reinforcement, payload: Payload) {
  const record = reinforcementRecordSchema.parse(payload)
  switch (record.collection) {
    case 'directives': upsert(data.directives, record.value); break
    case 'intentions': upsert(data.intentions, record.value); break
    case 'opportunities': upsert(data.opportunities, record.value); break
    case 'reviews': upsert(data.reviews, record.value); break
    case 'challenges': upsert(data.challenges, record.value); break
    case 'attempts': upsert(data.attempts, record.value); break
    case 'settings': data.settings = record.value; break
    case 'training': data.training = record.value; break
  }
}

function applyRecord(data: Workspace, record: EntityRecord) {
  const { kind, entity, payload } = record
  if (kind === 'profile' && payload) {
    data.preferences = { ...(data.preferences ?? defaultPreferences()), ...profile.parse(payload) }
  } else if (kind === 'coordination' && payload && data.piSync) {
    data.piSync.preferredReminder = wireSchemas.coordination.parse(payload).deviceId
  } else if (kind === 'reinforcement' && payload) {
    applyReinforcement(data.reinforcement, payload)
  } else if (kind === 'checks') {
    const existing = data.checks.find((item) => item.id === entity)
    if (payload) {
      const item = { answers: null, followUp: '', overrideReason: '', ...existing, ...wireSchemas.checks.parse(payload) }
      if (existing) Object.assign(existing, item)
      else data.checks.push(item)
      applyPrivate(data, 'checkText', entity)
      applyPrivate(data, 'checkChat', entity)
      if (item.status === 'submitted' || item.status === 'dismissed') {
        data.notifications = data.notifications.filter((notice) => notice.path !== checkInPath(entity))
      }
    } else if (!existing?.chat && !existing?.answers) {
      data.checks = data.checks.filter((item) => item.id !== entity)
    }
  } else if (kind === 'checkText' || kind === 'checkChat') {
    const item = data.checks.find((entry) => entry.id === entity)
    if (item && kind === 'checkText') {
      Object.assign(item, payload ? wireSchemas.checkText.parse(payload) : { answers: null, followUp: '', overrideReason: '' })
    } else if (item && kind === 'checkChat') {
      if (payload) item.chat = wireSchemas.checkChat.parse(payload).chat
      else delete item.chat
    }
  } else if (kind === 'taskNotes') {
    const item = data.tasks.find((entry) => entry.id === entity)
    if (item) item.completionNotes = payload ? wireSchemas.taskNotes.parse(payload).completionNotes : ''
  } else if (kind === 'eventNotes') {
    const item = data.taskEvents.find((entry) => entry.id === entity)
    if (item) item.reason = payload ? wireSchemas.eventNotes.parse(payload).reason : ''
  } else if (kind === 'recoveryText') {
    const item = data.recovery.find((entry) => entry.id === entity)
    if (item) Object.assign(item, payload ? wireSchemas.recoveryText.parse(payload) : { obstacle: '', action: defaultRecoveryAction })
  } else if (Object.hasOwn(collections, kind)) {
    const collection = kind as Collection
    const values = data[collection] as Array<Record<string, unknown>>
    const index = values.findIndex((item) => identifier(kind, item) === entity)
    if (payload) {
      let full = payload
      const previous = values[index]
      if (kind === 'tasks') full = { completionNotes: '', ...previous, ...payload }
      if (kind === 'taskEvents') {
        const event = wireSchemas.taskEvents.parse(payload)
        const old = previous ? collections.taskEvents.parse(previous) : undefined
        full = { ...event, reason: old?.reason ?? '',
          before: event.before ? { completionNotes: old?.before?.completionNotes ?? '', ...event.before } : null,
          after: { completionNotes: old?.after.completionNotes ?? '', ...event.after } }
      }
      if (kind === 'recovery') full = { obstacle: '', action: defaultRecoveryAction, ...previous, ...payload }
      const value = collections[collection].parse(full)
      if (index < 0) values.push(value)
      else values[index] = value
      if (kind === 'tasks') applyPrivate(data, 'taskNotes', entity)
      if (kind === 'taskEvents') applyPrivate(data, 'eventNotes', entity)
      if (kind === 'recovery') applyPrivate(data, 'recoveryText', entity)
    } else if (index >= 0) values.splice(index, 1)
  }
}

export function recomputeSyncedScores(data: Workspace, now: number) {
  if (!data.piSync) return
  data.taskEvents.sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id))
  const planDays = new Set(data.plans.map((plan) => plan.day))
  data.scores = [...data.scores.filter((entry) => !planDays.has(entry.day)),
    ...data.plans.map(({ day }) => scoreEngine.calculate(data, day, now))]
}

export function captureSyncChanges(before: Workspace, after: Workspace, now: number) {
  const state = after.piSync
  if (!state || state.serverId !== before.piSync?.serverId) return
  const scopes = selectedScopes(state)
  const old = projectWorkspace(before, selectedScopes(before.piSync))
  const next = projectWorkspace(after, scopes)
  for (const key of new Set([...old.keys(), ...next.keys()])) {
    if (state.outbox[key] || state.conflicts[key]) continue
    const prior = old.get(key), current = next.get(key)
    const record = current ?? (prior && { ...prior, payload: null })
    if (!record || !scopes.includes(record.scope) || (!current && !deletable.has(record.kind))) continue
    if (equal(prior?.payload ?? null, current?.payload ?? null)) continue
    if (!equal(state.heads[key]?.payload ?? null, record.payload)) state.outbox[key] = operation(state, record, now)
  }
}

function newer(state: PiSyncState, record: RemoteRecord): boolean {
  const key = recordKey(record.kind, record.entity)
  if ((state.heads[key]?.revision ?? 0) >= record.revision) return false
  state.heads[key] = record
  if (state.conflicts[key]) state.conflicts[key] = record
  return true
}

function rebase(base: NonNullable<Payload>, desired: NonNullable<Payload>, remote: NonNullable<Payload>) {
  const updated = { ...remote }
  for (const field of new Set([...Object.keys(base), ...Object.keys(desired)])) {
    if (equal(base[field], desired[field])) continue
    if (!equal(remote[field], base[field]) && !equal(remote[field], desired[field])) return null
    if (Object.hasOwn(desired, field)) updated[field] = desired[field]
    else delete updated[field]
  }
  return updated
}

function settleReceipt(data: Workspace, state: PiSyncState, outbox: Map<string, SyncOperation>,
  local: Map<string, EntityRecord>, receipt: SyncExchange['receipts'][number], now: number) {
  const sent = outbox.get(receipt.opId)
  if (!sent) return
  const key = recordKey(sent.kind, sent.entity)
  if (state.outbox[key]?.opId !== receipt.opId) return
  const record = validateRecord(receipt.record)
  if (record.kind !== sent.kind || record.entity !== sent.entity || record.scope !== sent.scope) {
    throw new Error('The server returned a mismatched acknowledgement.')
  }
  newer(state, record)
  const head = state.heads[key]
  const desired = local.get(key)?.payload ?? null
  delete state.outbox[key]
  if (receipt.status === 'conflict') {
    state.conflicts[key] = head
    return
  }
  if (equal(sent.payload, desired) || equal(head.payload, desired)) {
    applyRecord(data, head)
    return
  }
  const next = head.payload && sent.payload && desired ? rebase(sent.payload, desired, head.payload)
    : equal(sent.payload, head.payload) ? desired : undefined
  try {
    if (next === undefined || (!next && desired)) throw new Error('Concurrent edit')
    const item = validateRecord({ ...head, payload: next })
    applyRecord(data, item)
    state.outbox[key] = operation(state, item, now)
  } catch {
    state.conflicts[key] = head
  }
}

export function applyExchange(data: Workspace, scope: SyncScope, response: SyncExchange, now: number) {
  const state = data.piSync
  if (!state?.enabled || state.serverId !== response.serverId || state.deviceId !== response.deviceId ||
    !selectedScopes(state).includes(scope)) return false
  if (response.cursor < (state.cursor[scope] ?? 0)) throw new Error('The server returned an older change cursor.')
  const outbox = new Map(Object.values(state.outbox).map((item) => [item.opId, item]))
  const local = response.receipts.length ? projectWorkspace(data, [scope]) : new Map<string, EntityRecord>()
  for (const receipt of response.receipts) settleReceipt(data, state, outbox, local, receipt, now)
  let previous = state.cursor[scope] ?? 0
  for (const incoming of response.changes) {
    const item = validateRecord(incoming)
    if (item.scope !== scope || item.sequence <= previous || item.sequence > response.cursor) {
      throw new Error('The server returned an invalid change sequence.')
    }
    previous = item.sequence
    if (newer(state, item)) {
      const key = recordKey(item.kind, item.entity)
      if (!state.outbox[key] && !state.conflicts[key]) applyRecord(data, item)
    }
  }
  state.cursor[scope] = response.cursor
  if (scope === 'core') recomputeSyncedScores(data, now)
  return true
}

export function previewCounts(data: Workspace, options: SyncOptions, heads: Record<string, RemoteRecord>) {
  const local = projectWorkspace(data, selectedScopes(options))
  const counts = { uploads: 0, downloads: 0, conflicts: 0, matches: 0, recurringDuplicates: 0 }
  const serverRecurring = new Map(Object.values(heads).filter((entry) => entry.kind === 'tasks'
    && entry.payload?.seriesId && !entry.payload.deletedAt)
    .map((entry) => [String(entry.payload!.seriesId) + ':' + String(entry.payload!.day), entry.entity]))
  for (const [key, item] of local) {
    const remote = heads[key]
    if (!remote) counts.uploads += 1
    else if (equal(remote.payload, item.payload)) counts.matches += 1
    else counts.conflicts += 1
    if (item.kind === 'tasks' && item.payload?.seriesId && !item.payload.deletedAt) {
      const other = serverRecurring.get(String(item.payload.seriesId) + ':' + String(item.payload.day))
      if (other && other !== item.entity) counts.recurringDuplicates += 1
    }
  }
  for (const [key, item] of Object.entries(heads)) if (item.payload && !local.has(key)) counts.downloads += 1
  return counts
}

export function enrollWorkspace(data: Workspace, identity: SyncIdentity, url: string, options: SyncOptions,
  heads: Record<string, RemoteRecord>, cursor: PiSyncState['cursor'], now: number, restoreSavedProfile = false) {
  if (data.syncAccount || data.piSync) throw new Error('Disconnect the current workspace sync provider before enrolling.')
  if (previewCounts(data, options, heads).recurringDuplicates) throw new Error('Resolve duplicate recurring dates before enrolling.')
  if (restoreSavedProfile && heads['profile:profile']?.payload) {
    // The restored schedule will regenerate undelivered placeholders from local setup.
    data.checks = data.checks.filter((check) => !/^(schedule|task):/.test(check.id) || check.status !== 'pending'
      || check.servedAt || check.eligible || check.recoveredAt || check.answers || check.chat || check.at !== check.originalAt)
  }
  const local = projectWorkspace(data, selectedScopes(options))
  const state: PiSyncState = { ...identity, ...options, url, enabled: true, lastSync: null, preferredReminder: null,
    cursor, heads, outbox: {}, conflicts: {}, reviewed: [] }
  data.piSync = state
  // Apply core check state before its private text and transcript.
  const incoming = Object.entries(heads).sort(([, a], [, b]) => Number(a.scope !== 'core') - Number(b.scope !== 'core'))
  for (const [key, remote] of incoming) {
    if (!local.has(key) || (restoreSavedProfile && key === 'profile:profile')) applyRecord(data, remote)
    else if (!equal(local.get(key)?.payload, remote.payload)) state.conflicts[key] = remote
  }
  for (const [key, item] of local) if (!heads[key]) state.outbox[key] = operation(state, item, now)
  if (data.preferences) data.preferences.piSetup = 'off'
  recomputeSyncedScores(data, now)
}

export function changeSyncOptions(data: Workspace, options: SyncOptions, enabled: boolean, now: number) {
  const state = data.piSync
  if (!state) return
  const added = options.scopes.filter((scope) => !state.scopes.includes(scope))
  Object.assign(state, options, { enabled })
  for (const [key, item] of projectWorkspace(data, added)) {
    if (!state.outbox[key] && !state.conflicts[key] && !equal(state.heads[key]?.payload, item.payload)) {
      state.outbox[key] = operation(state, item, now)
    }
  }
}

export function preferReminders(data: Workspace, active: boolean, now: number) {
  const state = data.piSync
  if (!state || state.conflicts['coordination:coordination'] || state.outbox['coordination:coordination']) return
  state.preferredReminder = active ? state.deviceId : null
  state.outbox['coordination:coordination'] = operation(state, {
    scope: 'core', kind: 'coordination', entity: 'coordination', payload: { deviceId: state.preferredReminder },
  }, now)
}

export function resolveSyncConflict(data: Workspace, key: string, choice: 'local' | 'server' | 'both', now: number) {
  const state = data.piSync, remote = state?.conflicts[key]
  if (!state || !remote || !selectedScopes(state).includes(remote.scope)) return
  const local = projectWorkspace(data, [remote.scope]).get(key)
  const retainedOperations: SyncOperation[] = []
  if (choice !== 'local' && remote.kind === 'tasks') {
    const discardedEvents = new Set<string>()
    for (const [pendingKey, pending] of Object.entries(state.outbox)) {
      if (pending.kind === 'taskEvents' && pending.payload?.taskId === remote.entity && !state.heads[pendingKey]) {
        retainedOperations.push(pending)
        discardedEvents.add(pending.entity)
        delete state.outbox[pendingKey]
      }
    }
    for (const event of data.taskEvents) if (discardedEvents.has(event.id)) {
      const noteKey = recordKey('eventNotes', event.id)
      const note = state.outbox[noteKey]
      if (note) {
        retainedOperations.push(note)
        delete state.outbox[noteKey]
      } else if (event.reason) {
        retainedOperations.push(operation(state, {
          scope: 'responses', kind: 'eventNotes', entity: event.id, payload: { id: event.id, reason: event.reason },
        }, now))
      }
    }
    data.taskEvents = data.taskEvents.filter((event) => !discardedEvents.has(event.id))
  }
  if (choice === 'both') {
    if (!local?.payload || !['tasks', 'templates', 'wellness'].includes(remote.kind)) throw new Error('This record cannot be duplicated.')
    const id = newId()
    const payload = { ...local.payload, id }
    // A copied task starts its own history and cannot claim an existing commitment.
    if (remote.kind === 'tasks') Object.assign(payload, { status: 'Planned', completedAt: null,
      deletedAt: null, seriesId: null, recurrence: 'none', scored: false, checkpoint: null, deadlineCheck: false })
    const copy = validateRecord({ ...local, entity: id, payload })
    applyRecord(data, copy)
    state.outbox[recordKey(copy.kind, id)] = operation(state, copy, now)
  }
  if (choice === 'server' || choice === 'both') applyRecord(data, remote)
  else {
    const desired = validateRecord(local ?? { ...remote, payload: null })
    state.outbox[key] = operation(state, desired, now, true)
  }
  delete state.conflicts[key]
  state.reviewed.push({ at: iso(now), local: local ?? null, remote, choice, retainedOperations })
  recomputeSyncedScores(data, now)
}
