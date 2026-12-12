import { invoke, isTauri } from '@tauri-apps/api/core'
import { emptyWorkspace, workspaceSchema, type Workspace } from '../domain/model'
import { validNotificationPath } from '../domain/notifications'

export type WorkspaceMode = 'personal' | 'demo'
export interface StoredWorkspace { revision: number; data: Workspace }
export interface WorkspaceRepository {
  load(mode: WorkspaceMode): Promise<StoredWorkspace>
  save(mode: WorkspaceMode, expected: number, data: Workspace): Promise<number>
}

export class RevisionConflict extends Error {
  constructor() { super('The workspace changed in another window. Please retry your action.') }
}

export function indexedRepository(name = 'lock-it-preview'): WorkspaceRepository {
  let opening: Promise<IDBDatabase> | undefined
  function open() {
    opening ??= new Promise((resolve, reject) => {
      const request = indexedDB.open(name, 1)
      request.onupgradeneeded = () => request.result.createObjectStore('workspaces')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => { opening = undefined; reject(request.error) }
    })
    return opening
  }
  return {
    async load(mode) {
      const db = await open()
      return new Promise((resolve, reject) => {
        const request = db.transaction('workspaces').objectStore('workspaces').get(mode)
        request.onsuccess = () => {
          try {
            const item = request.result as StoredWorkspace | undefined
            resolve(item ? { revision: item.revision, data: workspaceSchema.parse(item.data) } : { revision: 0, data: emptyWorkspace() })
          } catch (error) { reject(error) }
        }
        request.onerror = () => reject(request.error)
      })
    },
    async save(mode, expected, data) {
      const db = await open()
      const clean = workspaceSchema.parse(data)
      return new Promise((resolve, reject) => {
        const tx = db.transaction('workspaces', 'readwrite')
        const store = tx.objectStore('workspaces')
        const check = store.get(mode)
        let mismatch = false
        check.onsuccess = () => {
          const current = check.result as StoredWorkspace | undefined
          if ((current?.revision ?? 0) !== expected) {
            mismatch = true
            tx.abort()
          } else store.put({ revision: expected + 1, data: clean }, mode)
        }
        tx.oncomplete = () => resolve(expected + 1)
        tx.onabort = () => reject(mismatch ? new RevisionConflict() : tx.error ?? new Error('Storage transaction failed.'))
        tx.onerror = () => reject(tx.error)
      })
    },
  }
}

export const repository: WorkspaceRepository = isTauri() ? {
  async load(mode) {
    const item = await invoke<{ revision: number; data: unknown }>('read_workspace', { mode })
    return { revision: item.revision, data: item.data ? workspaceSchema.parse(item.data) : emptyWorkspace() }
  },
  async save(mode, expected, data) {
    const clean = workspaceSchema.parse(data)
    try { return await invoke<number>('write_workspace', { mode, expected, data: clean }) }
    catch (error) { if (error === 'revision conflict') throw new RevisionConflict(); throw error }
  },
} : indexedRepository()

export function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function exportWorkspace(data: Workspace) {
  return JSON.stringify({ format: 'lock-it-workspace', data: {
    ...data, sync: [], conflicts: [], syncAccount: null, goalOutbox: [], schedulerObservedAt: null, piSync: null,
    preferences: data.preferences ? { ...data.preferences, piSetup: 'off' } : null,
  } }, null, 2)
}

export function importWorkspace(text: string) {
  const file = JSON.parse(text) as { format?: unknown; data?: unknown } | null
  if (file?.format !== 'lock-it-workspace') throw new Error('Choose a Lock It JSON backup.')
  const data = workspaceSchema.parse(file.data)
  const groups = [
    ...[data.tasks, data.checks, data.taskEvents, data.templates, data.responses, data.recovery, data.scoreEvents,
      data.scoreCorrections, data.wellness, data.sessions, data.notifications, data.coachMemory].map((items) => items.map(({ id }) => id)),
    ...[data.plans, data.scores, data.debriefs].map((items) => items.map(({ day }) => day)),
  ]
  if (groups.some((items) => new Set(items).size !== items.length)
    || data.plans.some((plan) => new Set(plan.commitments.map((item) => item.taskId)).size !== plan.commitments.length)) {
    throw new Error('This backup contains duplicate records.')
  }
  return { ...data, syncAccount: null, sync: [], conflicts: [], goalOutbox: [], schedulerObservedAt: null, piSync: null,
    preferences: data.preferences ? { ...data.preferences, piSetup: 'off' as const } : null,
    reinforcement: { ...data.reinforcement, device: { ...data.reinforcement.device, desktop: false, tray: false, foreground: false } },
    notifications: data.notifications.map((notice) => validNotificationPath(notice.path) ? notice : { ...notice, path: '/' }) }
}

export function csv(rows: (string | number | null)[][]) {
  return rows.map((row) => row.map((cell) => {
    let value = String(cell ?? '')
    if (typeof cell === 'string' && /^[\s]*[=+\-@\t\r]/.test(value)) value = "'" + value
    return '"' + value.replaceAll('"', '""') + '"'
  }).join(',')).join('\r\n')
}
