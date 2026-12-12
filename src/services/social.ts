import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js'
import { create } from 'zustand'
import { z } from 'zod'
import { useWorkspace } from '../app/workspace'
import { localDay } from '../domain/calendar'
import { instant, iso, newId, taskSchema, type Task, type Workspace } from '../domain/model'

const uuid = z.uuid()
const flagSchema = z.object({
  score: z.boolean().optional(), count: z.boolean().optional(), goal: z.boolean().optional(), activity: z.boolean().optional(),
  partner: z.boolean().optional(), intervene: z.boolean().optional(), muted: z.boolean().optional(),
})
const dateTime = z.string().refine((value) => Number.isFinite(instant(value)))
const friendSchema = z.object({
  id: uuid, name: z.string(), username: z.string(), state: z.enum(['accepted', 'incoming', 'outgoing']),
  permissions: flagSchema, score: z.number().nullable(), done: z.number().nullable(), total: z.number().nullable(),
  updated_at: dateTime.nullable(),
})
const profileSchema = z.object({
  user_id: uuid, username: z.string(), display_name: z.string(), invite_code: z.string(), zone: z.string(),
  alerts_enabled: z.boolean(), alert_threshold: z.number(), alert_after: z.string(), quiet_start: z.string(), quiet_end: z.string(),
})
const person = z.object({ id: uuid, name: z.string() })
export const goalTypes = ['Collaborative', 'First to finish', 'Complete by deadline', 'Consistency challenge'] as const
const goalSchema = z.object({
  id: uuid, owner: uuid, title: z.string(), description: z.string(), criteria: z.string(), kind: z.enum(goalTypes),
  starts: dateTime, deadline: dateTime, zone: z.string(), repeats: z.enum(['none', 'daily', 'weekly']), accepted: z.boolean(),
  participants: z.array(person.extend({ accepted: z.boolean() })),
  reports: z.array(z.object({ member: uuid, period: z.string(), reported_at: dateTime, received_at: dateTime })),
})
const socialSchema = z.object({
  profile: profileSchema.nullable(), friends: z.array(friendSchema), goals: z.array(goalSchema), blocked: z.array(person),
  inbox: z.array(z.object({ id: uuid, kind: z.string(), subject: uuid.nullable(), at: dateTime, read_at: dateTime.nullable(), sender: z.string() })),
})
export const searchSchema = z.array(z.object({ user_id: uuid, username: z.string(), display_name: z.string() }))
export type Friend = z.infer<typeof friendSchema>
export type Goal = z.infer<typeof goalSchema>
export type SocialSnapshot = z.infer<typeof socialSchema>

export interface SocialService {
  request<T>(name: string, args?: Record<string, unknown>, schema?: z.ZodType<T>): Promise<T>
  subscribe(account: string, refresh: () => void): () => void
}
export interface SyncService {
  refresh(account: string): Promise<void>
  resolve(recordId: string, strategy: 'local' | 'remote' | 'both'): Promise<void>
}

type OnlineDatabase = { public: {
  Tables: {
    lock_inbox: { Row: { recipient: string }; Insert: never; Update: never; Relationships: [] }
    lock_task_records: { Row: { id: string; owner: string; version: number; payload: unknown }; Insert: never; Update: never; Relationships: [] }
  }
  Views: Record<string, never>
  Functions: Record<string, { Args: Record<string, unknown>; Returns: unknown }>
} }
let backend: SupabaseClient<OnlineDatabase> | null = null
const offlinePreview = import.meta.env.VITE_LOCK_IT_WORKTREE === '1'
const url = offlinePreview ? undefined : import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = offlinePreview ? undefined : import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined
if (url?.startsWith('https://') && key) {
  try {
    backend = createClient<OnlineDatabase>(url, key, { auth: { persistSession: false, detectSessionInUrl: false } })
  } catch { backend = null }
}

type OnlineState = {
  session: Session | null
  snapshot: SocialSnapshot | null
  phase: 'offline' | 'connecting' | 'connected' | 'error'
  error: string
}
export const useOnline = create<OnlineState>(() => ({ session: null, snapshot: null, phase: 'offline', error: '' }))
backend?.auth.onAuthStateChange((_event, session) => {
  const same = session?.user.id === useOnline.getState().session?.user.id
  useOnline.setState({ session, ...(same ? {} : { snapshot: null, phase: session ? 'connecting' : 'offline', error: '' }) })
})
export const onlineConfigured = Boolean(backend)

export async function authenticate(email: string, password: string, register: boolean) {
  if (!backend) throw new Error('There is no configured backend.')
  const result = register ? await backend.auth.signUp({ email, password }) : await backend.auth.signInWithPassword({ email, password })
  if (result.error) throw new Error(result.error.message)
  return Boolean(result.data.session)
}
export async function signOut() {
  const result = await backend?.auth.signOut({ scope: 'local' })
  if (result?.error) throw new Error(result.error.message)
}

class ServiceError extends Error {
  constructor(message: string, public code: string) { super(message) }
}
export const social: SocialService = {
  async request<T>(name: string, args = {}, schema?: z.ZodType<T>) {
    if (!backend || !useOnline.getState().session) throw new Error('Sign in to continue.')
    const result = await backend.rpc(name, args)
    if (result.error) throw new ServiceError(result.error.message, result.error.code)
    return schema ? schema.parse(result.data) : result.data as T
  },
  subscribe(account, refresh) {
    const client = backend
    if (!client) return () => undefined
    const channel = client.channel('lock-it-' + account)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'lock_inbox', filter: 'recipient=eq.' + account }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'lock_task_records', filter: 'owner=eq.' + account }, refresh)
      .subscribe()
    return () => { void client.removeChannel(channel) }
  },
}

const pushSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('accepted'), version: z.number().int().positive() }),
  z.object({ state: z.literal('conflict'), version: z.number().int().positive(), payload: taskSchema }),
])
const taskRecordSchema = z.array(z.object({ id: uuid, version: z.number().int().positive(), payload: taskSchema }))

function receiveTask(draft: Workspace, record: Task, at: number) {
  const before = draft.tasks.find((entry) => entry.id === record.id) ?? null
  draft.tasks = [...draft.tasks.filter((entry) => entry.id !== record.id), record]
  draft.taskEvents.push({ id: newId(), taskId: record.id, before, after: record, at: iso(at), kind: before ? 'updated' : 'created', reason: 'Task synchronized' })
}

function setConflict(draft: Workspace, record: Task, version: number, account: string) {
  draft.conflicts = [...draft.conflicts.filter((entry) => entry.recordId !== record.id), { recordId: record.id, remote: record, version, account }]
}

function assertAccount(account: string, connectionRequired = true) {
  const { mode, data } = useWorkspace.getState()
  if (mode !== 'personal' || useOnline.getState().session?.user.id !== account
      || (connectionRequired && data.syncAccount !== account)) throw new Error('The active workspace or account changed.')
}

let refreshing = false
export async function refreshOnline(account: string) {
  if (refreshing || !navigator.onLine) return
  refreshing = true
  try {
    assertAccount(account, false)
    let snapshot = await social.request('lock_social', {}, socialSchema)
    assertAccount(account, false)
    const { data, mutate } = useWorkspace.getState()
    if (snapshot.profile && data.preferences) {
      if (snapshot.profile.zone !== data.preferences.zone) {
        await social.request('lock_profile', { handle: snapshot.profile.username, name: snapshot.profile.display_name, timezone_name: data.preferences.zone })
      }
      const now = Date.now()
      const day = localDay(now, data.preferences.zone)
      const score = data.scores.find((entry) => entry.day === day)
      const scheduled = snapshot.profile.alerts_enabled || snapshot.friends.some((entry) =>
        entry.state === 'accepted' && (entry.permissions.score || entry.permissions.count || entry.permissions.activity))
      if (scheduled) await social.request('lock_publish', {
        local_day: day, daily_score: score?.value ?? null, completed: score?.completed ?? 0,
        committed: score?.committed ?? 0, missed: score?.missed ?? 0, rest_day: score?.kind === 'rest', observed_at: iso(now),
      })
      for (const report of data.goalOutbox.filter((entry) => entry.account === account && !entry.error)) {
        assertAccount(account, false)
        try {
          await social.request('lock_goal_report', { goal_key: report.goalId, mutation_key: report.id, reported: report.reported })
          await mutate((draft) => {
            assertAccount(account, false)
            draft.goalOutbox = draft.goalOutbox.filter((entry) => entry.id !== report.id)
          }, { remote: true })
        } catch (error) {
          if (!(error instanceof ServiceError) || !['P0001', '23503'].includes(error.code)) throw error
          await mutate((draft) => {
            assertAccount(account, false)
            const item = draft.goalOutbox.find((entry) => entry.id === report.id)
            if (item) item.error = error.message
          }, { remote: true })
        }
      }
      if (data.syncAccount === account) await taskSync.refresh(account)
      if (data.goalOutbox.some((entry) => entry.account === account)) snapshot = await social.request('lock_social', {}, socialSchema)
    }
    assertAccount(account, false)
    useOnline.setState({ snapshot, phase: 'connected', error: '' })
  } catch (error) {
    if (useOnline.getState().session?.user.id === account) {
      useOnline.setState({ phase: navigator.onLine ? 'error' : 'offline',
        error: error instanceof Error ? error.message : 'Online workspace is temporarily unavailable.' })
    }
  } finally { refreshing = false }
}

export const taskSync: SyncService = {
  async refresh(account) {
    const client = backend
    if (!client) return
    assertAccount(account)
    const { data, mutate } = useWorkspace.getState()
    const blocked = new Set(data.conflicts.filter((item) => item.account === account).map((item) => item.recordId))
    for (const entry of data.sync.filter((event) => event.account === account && event.version === 0)) {
      if (blocked.has(entry.recordId)) continue
      assertAccount(account)
      const result = await social.request('lock_push_task', {
        mutation_id: entry.id, task_id: entry.recordId, base_version: entry.base, record_payload: entry.record,
      }, pushSchema)
      if (result.state === 'conflict') blocked.add(entry.recordId)
      const saved = await mutate((draft) => {
        assertAccount(account)
        if (result.state === 'accepted') {
          const event = draft.sync.find((item) => item.id === entry.id)
          if (event) event.version = result.version
        } else setConflict(draft, result.payload, result.version, account)
      }, { remote: true })
      if (!saved) throw new Error('The sync receipt could not be saved locally. It will be retried.')
    }
    assertAccount(account)
    // Fetch in stable ID order so PostgREST page limits cannot silently truncate the task store.
    const records: z.infer<typeof taskRecordSchema> = []
    let offset = 0
    for (;;) {
      const response = await client.from('lock_task_records').select('id, version, payload').eq('owner', account).order('id').range(offset, offset + 499)
      if (response.error) throw new Error(response.error.message)
      const batch = taskRecordSchema.parse(response.data)
      records.push(...batch)
      if (batch.length < 500) break
      offset += batch.length
    }
    await mutate((draft, now) => {
      assertAccount(account)
      for (const entry of records) {
        const local = draft.sync.filter((event) => event.recordId === entry.id && event.account === account)
        const known = local.findLast((event) => event.version > 0)?.version ?? 0
        if (entry.version <= known) continue
        if (local.some((event) => event.version === 0)) {
          setConflict(draft, entry.payload, entry.version, account)
          continue
        }
        receiveTask(draft, entry.payload, now)
        draft.sync.push({ id: newId(), recordId: entry.id, account, base: entry.version - 1, version: entry.version,
          at: iso(now), record: entry.payload })
      }
    }, { remote: true })
  },
  async resolve(recordId, strategy) {
    const { mutate, data } = useWorkspace.getState()
    const account = data.syncAccount
    if (!account) throw new Error('Task sync is disabled.')
    const ok = await mutate((draft, now) => {
      assertAccount(account)
      const conflict = draft.conflicts.find((entry) => entry.recordId === recordId && entry.account === account)
      const local = draft.tasks.find((entry) => entry.id === recordId)
      if (!conflict || !local) throw new Error('This task conflict is no longer available.')
      draft.sync = draft.sync.filter((event) => event.account !== account || event.recordId !== recordId || event.version > 0)
      if (strategy === 'remote' || strategy === 'both') {
        receiveTask(draft, conflict.remote, now)
        draft.sync.push({ id: newId(), recordId, account, at: iso(now), base: conflict.version - 1, version: conflict.version, record: conflict.remote })
      }
      if (strategy !== 'remote') {
        const record = strategy === 'both' ? { ...local, id: newId(), deletedAt: null, seriesId: null, recurrence: 'none' as const } : local
        if (strategy === 'both') receiveTask(draft, record, now)
        draft.sync.push({ id: newId(), recordId: record.id, account, at: iso(now), base: strategy === 'both' ? 0 : conflict.version,
          version: 0, record })
      }
      draft.conflicts = draft.conflicts.filter((entry) => entry !== conflict)
    }, { remote: true })
    if (!ok) throw new Error(useWorkspace.getState().error)
    await refreshOnline(account)
  },
}
