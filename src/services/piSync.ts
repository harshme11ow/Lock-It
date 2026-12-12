import { invoke } from '@tauri-apps/api/core'
import { create } from 'zustand'
import { useWorkspace } from '../app/workspace'
import { applyExchange, enrollWorkspace, previewCounts, projectWorkspace, recordKey, selectedScopes, validateRecord } from '../domain/piSync'
import { exchangeSchema, identitySchema, type PiSyncState, type RemoteRecord, type SyncIdentity, type SyncOperation,
  type SyncOptions, type SyncScope } from '../domain/piState'
import { iso } from '../domain/model'
import { windowsDesktop } from './native'

export const piAvailable = windowsDesktop && import.meta.env.VITE_LOCK_IT_WORKTREE !== '1'
export const defaultSyncUrl = 'https://harshypi.taildac125.ts.net:8443/lock-it/api/v1'
type Phase = 'idle' | 'uploading' | 'downloading' | 'synced' | 'offline' | 'unavailable'
export const usePiConnection = create<{ phase: Phase; error: string; lastSuccess: number; intentionsAvailable?: boolean }>(() => ({
  phase: 'idle', error: '', lastSuccess: 0,
}))
const update = usePiConnection.setState
const maximumPages = 48
const encoder = new TextEncoder()

export function syncError(error: unknown) {
  if (typeof error === 'string') return error
  return error instanceof Error ? error.message : 'Synchronization could not finish.'
}

export function normalizeSyncUrl(input: string) {
  try {
    const url = new URL(input.trim())
    const path = url.pathname.replace(/\/+$/, '')
    if (url.protocol === 'https:' && url.hostname.endsWith('.ts.net') && !url.username && !url.password &&
        !url.search && !url.hash && path.endsWith('/api/v1') && /^[a-zA-Z0-9/-]+$/.test(path)) return url.origin + path
  } catch { /* Present the same validation message for malformed URLs. */ }
  throw new Error('Enter a private Tailscale HTTPS API URL ending in /api/v1.')
}

async function request(url: string, token?: string, body?: object) {
  return invoke<unknown>('pi_request', { url: normalizeSyncUrl(url), token, body }).catch((error: unknown) => {
    throw new Error(syncError(error))
  })
}

export async function testPiConnection(url: string, token?: string) {
  return identitySchema.parse(await request(url, token))
}

function batchRequest(scope: SyncScope, cursor: number, operations: SyncOperation[]) {
  return { schema: 1, policy: 1, scope, cursor, operations }
}

export interface EnrollmentPreview {
  url: string
  identity: SyncIdentity
  options: SyncOptions
  heads: Record<string, RemoteRecord>
  cursor: PiSyncState['cursor']
  counts: ReturnType<typeof previewCounts>
  local: string
}

export async function previewEnrollment(input: string, token: string | undefined, options: SyncOptions): Promise<EnrollmentPreview> {
  const url = normalizeSyncUrl(input)
  const identity = await testPiConnection(url, token)
  const heads: Record<string, RemoteRecord> = {}
  const cursor: PiSyncState['cursor'] = {}
  for (const scope of selectedScopes(options)) {
    if (scope === 'intentions' && !identity.intentions) continue
    for (let count = 0; ; count++) {
      if (count >= 1000) throw new Error('The preview reached the maximum workspace history size.')
      const last = cursor[scope] ?? 0
      const response = exchangeSchema.parse(await request(url, token, batchRequest(scope, last, [])))
      if (response.serverId !== identity.serverId || response.deviceId !== identity.deviceId || response.cursor < last ||
        (response.more && response.cursor === last)) throw new Error('The server changed during the merge preview.')
      let sequence = last
      for (const record of response.changes) {
        const item = validateRecord(record)
        if (item.scope !== scope || item.sequence <= sequence || item.sequence > response.cursor) {
          throw new Error('The server returned an invalid change sequence.')
        }
        heads[recordKey(item.kind, item.entity)] = item
        sequence = item.sequence
      }
      cursor[scope] = response.cursor
      if (!response.more) break
    }
  }
  const data = useWorkspace.getState().data
  return { url, identity, options, heads, cursor, counts: previewCounts(data, options, heads),
    local: JSON.stringify([...projectWorkspace(data, selectedScopes(options))]) }
}

let confirming = false

export async function confirmEnrollment(preview: EnrollmentPreview, token?: string) {
  if (confirming) throw new Error('A connection is already being set up.')
  confirming = true
  try {
    await saveEnrollment(preview, token)
  } finally {
    confirming = false
  }
}

async function saveEnrollment(preview: EnrollmentPreview, token?: string) {
  const current = useWorkspace.getState()
  const { url, identity, options, heads, cursor, local } = preview
  if (current.mode !== 'personal' || current.data.piSync || current.data.syncAccount) throw new Error('Open an unlinked personal workspace.')
  const authenticated = await testPiConnection(url, token)
  if (authenticated.deviceId !== identity.deviceId || authenticated.serverId !== identity.serverId) {
    throw new Error('The device or server changed. Create a new preview.')
  }
  if (!token && !automaticSetupPending()) return
  await invoke('pi_backup_workspace')
  if (token) await invoke('pi_store_credential', { url, token })
  const ok = await current.mutate((draft, now) => {
    if (useWorkspace.getState().mode !== 'personal' || (!token && !automaticSetupPending())) {
      throw new Error('The workspace setup changed. Try connecting again.')
    }
    if (local !== JSON.stringify([...projectWorkspace(draft, selectedScopes(options))])) {
      throw new Error('Local records changed during the preview. Refresh it before enrolling.')
    }
    enrollWorkspace(draft, identity, url, options, heads, cursor, now, !token && draft.preferences?.piSetup === 'new')
  }, { piRemote: true, background: !token })
  if (!ok) {
    if (token && !useWorkspace.getState().data.piSync) {
      await invoke('pi_forget_credential', { url }).catch(() => undefined)
    }
    throw new Error(useWorkspace.getState().error || 'Could not enroll the workspace.')
  }
}

export async function disconnectPi() {
  const { data, mutate } = useWorkspace.getState()
  const state = data.piSync
  if (!state) return
  // Preserve the original queue and conflicts in a consistent local copy.
  await invoke('pi_backup_workspace')
  await invoke('pi_forget_credential', { url: state.url })
  if (!await mutate((draft) => {
    draft.piSync = null
    if (draft.preferences) draft.preferences.piSetup = 'off'
  }, { piRemote: true })) {
    throw new Error('The credential was removed. Retry disconnecting to clear the local connection.')
  }
  update({ phase: 'idle', error: '', lastSuccess: 0 })
}

type WorkspaceState = ReturnType<typeof useWorkspace.getState>
function automaticSetupPending(state: WorkspaceState = useWorkspace.getState()) {
  return state.status === 'ready' && state.mode === 'personal' && Boolean(state.data.preferences &&
    state.data.preferences.piSetup !== 'off' && !state.data.piSync && !state.data.syncAccount)
}

export const usePiEnrollment = create<{ connecting: boolean; error: string }>(() => ({ connecting: false, error: '' }))
let enrolling: Promise<void> | undefined

export function connectPiAutomatically() {
  if (enrolling) return enrolling
  if (!piAvailable || !automaticSetupPending()) return Promise.resolve()
  if (!navigator.onLine) {
    usePiEnrollment.setState({ error: 'Connect to your network and Tailscale. Lock It will retry.' })
    return Promise.resolve()
  }
  usePiEnrollment.setState({ connecting: true, error: '' })
  enrolling = (async () => {
    try {
      const identity = identitySchema.parse(await invoke('pi_auto_enroll', { url: defaultSyncUrl }))
      if (!automaticSetupPending()) return
      const preview = await previewEnrollment(defaultSyncUrl, undefined, { interval: 45, scopes: [] })
      if (!automaticSetupPending()) return
      if (preview.identity.serverId !== identity.serverId || preview.identity.deviceId !== identity.deviceId) {
        throw new Error('The server or device identity changed during setup.')
      }
      await confirmEnrollment(preview)
    } catch (error) {
      if (automaticSetupPending()) usePiEnrollment.setState({ error: syncError(error) })
    } finally {
      enrolling = undefined
      usePiEnrollment.setState({ connecting: false })
    }
  })()
  return enrolling
}

export function startPiEnrollment() {
  if (!piAvailable) return () => undefined
  let timer: number | undefined
  let disposed = false
  function schedule(delay: number) {
    window.clearTimeout(timer)
    if (!disposed && automaticSetupPending()) {
      timer = window.setTimeout(() => {
        void connectPiAutomatically().finally(() => schedule(document.hidden ? 120_000 : 45_000))
      }, delay)
    }
  }
  const unsubscribe = useWorkspace.subscribe((current, previous) => {
    if (automaticSetupPending(current) === automaticSetupPending(previous)) return
    if (!automaticSetupPending(current)) usePiEnrollment.setState({ error: '' })
    else if (!navigator.onLine) usePiEnrollment.setState({ error: 'Connect to your network and Tailscale. Lock It will retry.' })
    schedule(0)
  })
  const online = () => schedule(150)
  window.addEventListener('online', online)
  schedule(0)
  return () => {
    disposed = true
    window.clearTimeout(timer)
    unsubscribe()
    window.removeEventListener('online', online)
  }
}

function batch(state: PiSyncState, scope: SyncScope) {
  const operations: SyncOperation[] = []
  let bytes = 128
  for (const item of Object.values(state.outbox)) {
    if (item.scope !== scope) continue
    // A task's canonical record must be accepted before advancing its audit events.
    const dependency = item.kind === 'taskEvents' ? 'tasks:' + String(item.payload?.taskId)
      : ['checks', 'scoreEvents', 'scoreCorrections'].includes(item.kind) ? 'plans:' + String(item.payload?.day)
      : undefined
    if (dependency && (state.conflicts[dependency] || state.outbox[dependency])) continue
    const size = encoder.encode(JSON.stringify(item)).length + 1
    if (size > 384 * 1024 + 4096) throw new Error('A local record exceeds the HarshyPi sync limit.')
    if (operations.length >= 8 || bytes + size > 1024 * 1024) break
    operations.push(item)
    bytes += size
  }
  return operations
}

function active() {
  const { data, status, mode } = useWorkspace.getState()
  return mode === 'personal' && status === 'ready' && data.piSync?.enabled ? data.piSync : null
}

let running: Promise<void> | undefined
let failures = 0
let retryAt = 0

export function syncPiNow(manual = true) {
  if (running) return running
  const connection = active()
  if (!piAvailable || !connection) return Promise.resolve()
  if (!navigator.onLine) {
    update({ phase: 'offline', error: '' })
    return Promise.resolve()
  }
  if (!manual && Date.now() < retryAt) return Promise.resolve()
  running = (async () => {
    try {
      const sameConnection = () => {
        const current = active()
        return current?.deviceId === connection.deviceId && current.serverId === connection.serverId ? current : null
      }
      for (const scope of selectedScopes(connection)) {
        if (scope === 'intentions') {
          const identity = await testPiConnection(connection.url)
          if (!sameConnection()) return
          if (identity.serverId !== connection.serverId || identity.deviceId !== connection.deviceId) {
            throw new Error('This is a different HarshyPi workspace. Check the server before reconnecting.')
          }
          update({ intentionsAvailable: identity.intentions === true })
          if (!identity.intentions) continue
        }
        let page = 0
        for (; page < maximumPages; page++) {
          const state = sameConnection()
          if (!state) return
          if (!selectedScopes(state).includes(scope)) break
          const operations = batch(state, scope)
          const cursor = state.cursor[scope] ?? 0
          update({ phase: operations.length ? 'uploading' : 'downloading', error: '' })
          const response = exchangeSchema.parse(await request(state.url, undefined, batchRequest(scope, cursor, operations)))
          if (response.serverId !== state.serverId || response.deviceId !== state.deviceId) {
            throw new Error('This is a different HarshyPi workspace. Check the server before reconnecting.')
          }
          const expected = new Set(operations.map((item) => item.opId))
          if (!response.receipts.every(({ opId }) => expected.delete(opId)) || expected.size) {
            throw new Error('HarshyPi did not confirm the complete batch. The uploads will retry.')
          }
          if (!sameConnection()) return
          if (response.cursor !== cursor || response.receipts.length || response.changes.length) {
            const saved = await useWorkspace.getState().mutate((draft, now) => {
              if (applyExchange(draft, scope, response, now) && draft.piSync) draft.piSync.lastSync = iso(now)
            }, { piRemote: true, background: true })
            if (!saved) throw new Error('Could not save the synchronized changes. They will retry.')
          }
          const next = sameConnection()
          if (!next || (!response.more && !batch(next, scope).length)) break
        }
      }
      const state = sameConnection()
      if (!state) return
      const now = Date.now()
      if (!state.lastSync || now - Date.parse(state.lastSync) >= state.interval * 1500) {
        await useWorkspace.getState().mutate((draft) => {
          if (draft.piSync?.deviceId === state.deviceId && draft.piSync.enabled) draft.piSync.lastSync = iso(now)
        }, { piRemote: true, background: true })
      }
      failures = 0
      retryAt = 0
      update({ phase: 'synced', lastSuccess: now, error: '' })
    } catch (error) {
      if (!active() || active()?.deviceId !== connection.deviceId) return
      failures += 1
      retryAt = Date.now() + Math.min(15 * 60_000, 15_000 * 2 ** Math.min(failures - 1, 7)) * (.75 + Math.random() / 2)
      update({ phase: navigator.onLine ? 'unavailable' : 'offline', error: syncError(error) })
    }
  })().finally(() => { running = undefined })
  return running
}

export function startPiSync() {
  if (!piAvailable) return () => undefined
  let timer: number | undefined
  let disposed = false
  function schedule(delay?: number) {
    window.clearTimeout(timer)
    const state = active()
    if (!state || disposed || !navigator.onLine) return
    const interval = state.interval * (document.hidden ? 4 : 1) * 1000
    timer = window.setTimeout(() => {
      void syncPiNow(false).finally(() => schedule())
    }, Math.max(delay ?? interval, retryAt - Date.now(), 0))
  }
  const unsubscribe = useWorkspace.subscribe((next, previous) => {
    const old = previous.mode === 'personal' ? previous.data.piSync : null
    const state = next.mode === 'personal' ? next.data.piSync : null
    if (state?.enabled && (!old?.enabled || state.deviceId !== old.deviceId)) {
      failures = 0
      retryAt = 0
      schedule(0)
    } else if (state?.enabled && !running && old &&
      (state.interval !== old.interval || state.scopes.join() !== old.scopes.join() ||
        Object.values(state.outbox).some((item) => old.outbox[recordKey(item.kind, item.entity)]?.opId !== item.opId))) {
      schedule(900)
    } else if (!state?.enabled) {
      window.clearTimeout(timer)
    }
  })
  const resume = () => schedule(document.hidden ? undefined : 300)
  const online = () => { failures = 0; retryAt = 0; schedule(200) }
  const offline = () => {
    window.clearTimeout(timer)
    if (active()) update({ phase: 'offline', error: '' })
  }
  window.addEventListener('focus', resume)
  window.addEventListener('online', online)
  window.addEventListener('offline', offline)
  document.addEventListener('visibilitychange', resume)
  schedule(0)
  return () => {
    disposed = true
    window.clearTimeout(timer)
    unsubscribe()
    window.removeEventListener('focus', resume)
    window.removeEventListener('online', online)
    window.removeEventListener('offline', offline)
    document.removeEventListener('visibilitychange', resume)
  }
}

export function piSyncLabel(state: PiSyncState, phase: Phase) {
  if (!state.enabled) return 'Sync paused'
  if (phase === 'offline') return 'Offline'
  if (phase === 'unavailable') return 'Server unavailable'
  if (phase === 'uploading' || phase === 'downloading') return 'Synchronizing'
  if (Object.keys(state.conflicts).length) return 'Sync conflicts'
  if (Object.keys(state.outbox).length) return 'Changes pending'
  return phase === 'synced' || state.lastSync ? 'Synced' : 'Connecting'
}
