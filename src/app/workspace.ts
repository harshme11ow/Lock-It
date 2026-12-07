import { create } from 'zustand'
import { addDays, localDay } from '../domain/calendar'
import { demoWorkspace } from '../domain/demo'
import { elapsedFocus, finishFocus } from '../domain/focus'
import { emptyWorkspace, instant, iso, newId, type Workspace } from '../domain/model'
import { nativeBatch, queueNotifications } from '../domain/notifications'
import { liveChecks, wakingWindow } from '../domain/scheduling'
import { recordScores } from '../domain/scoring'
import { expandRecurring } from '../domain/tasks'
import { setQuickAdd, setTray, systemNotifications } from '../services/native'
import { repository, RevisionConflict, type WorkspaceMode } from '../services/database'

type Mutation = (data: Workspace, now: number) => void
interface WorkspaceStore {
  data: Workspace
  mode: WorkspaceMode
  now: number
  status: 'loading' | 'ready' | 'failed'
  error: string
  load: (mode?: WorkspaceMode) => Promise<void>
  mutate: (change: Mutation, options?: { remote?: boolean; background?: boolean }) => Promise<boolean>
  tick: (force?: boolean) => void
  clearError: () => void
}

let revision = 0
let operations = Promise.resolve()
let lastObservation: number | null = null
let lastQueuedTick = 0
function serial(work: () => Promise<void>) {
  operations = operations.then(work, work)
  return operations
}

function reconcile(data: Workspace, now: number) {
  if (!data.preferences) return
  expandRecurring(data, localDay(now, data.preferences.zone), now)
  const prior = data.schedulerObservedAt ? instant(data.schedulerObservedAt) : null
  const eventsBefore = data.scoreEvents.length
  liveChecks(data, now, { lastAt: lastObservation ?? prior, reopening: lastObservation === null })
  recordScores(data, now)
  if (prior === null || now < prior || now - prior >= 60_000 || data.scoreEvents.length !== eventsBefore
    || data.checks.some((entry) => entry.servedAt === iso(now) || entry.recoveredAt === iso(now))) {
    data.schedulerObservedAt = iso(now)
  }
  queueNotifications(data, now)
  const running = data.sessions.find((session) => !session.endedAt && session.target && elapsedFocus(session, now) >= session.target)
  if (running) {
    const endedAt = running.resumedAt ? Math.min(now, instant(running.resumedAt) + running.target - running.elapsed) : now
    finishFocus(running, endedAt, '')
    data.notifications.push({ id: 'focus:' + running.id, at: iso(now), group: 'Focus', read: false, path: '/focus',
      title: running.mode === 'Pomodoro' ? 'Time for a break' : 'Focus session complete',
      body: 'Open Focus Mode to reflect on what you accomplished.' })
  }
}

export const useWorkspace = create<WorkspaceStore>((set, get) => ({
  data: emptyWorkspace(), mode: 'personal', now: Date.now(), status: 'loading', error: '',
  async load(mode = localStorage.getItem('lock-it-mode') === 'personal' ? 'personal' : 'demo') {
    const choice = mode
    set({ status: 'loading', error: '' })
    await serial(async () => {
      try {
        const saved = await repository.load(choice)
        const sample = demoWorkspace(Date.now())
        const data = choice === 'demo' && !saved.revision ? sample.data : saved.data
        const now = choice === 'demo' ? sample.now : Date.now()
        revision = saved.revision
        lastObservation = null
        lastQueuedTick = 0
        localStorage.setItem('lock-it-mode', choice)
        set({ mode: choice, data, now, status: 'ready' })
        void setTray(choice === 'personal' && (data.preferences?.tray ?? false)).catch(() => undefined)
        void setQuickAdd(choice === 'personal' && (data.preferences?.quickAdd ?? false)).catch(() => undefined)
      } catch {
        set({ status: 'failed', error: 'Lock It could not open the workspace. Your saved data has been preserved.' })
      }
    })
    if (choice === 'personal') await get().mutate(() => undefined, { background: true })
  },
  async mutate(change, options) {
    let success = false
    await serial(async () => {
      const state = get()
      if (state.status !== 'ready') return
      const data = structuredClone(state.data)
      const now = state.mode === 'demo' ? state.now : Date.now()
      if (!options?.background) set({ error: '' })
      try {
        change(data, now)
        if (state.mode !== 'demo') reconcile(data, now)
        if (data.syncAccount && !options?.remote && state.data.syncAccount === data.syncAccount) {
          const known = new Map(state.data.tasks.map((task) => [task.id, task]))
          for (const task of data.tasks) {
            if (JSON.stringify(known.get(task.id)) === JSON.stringify(task)) continue
            const previous = data.sync.findLast((event) => event.recordId === task.id && event.account === data.syncAccount)
            data.sync.push({ id: newId(), recordId: task.id, account: data.syncAccount, at: iso(now), record: task,
              version: 0, base: previous ? previous.version || previous.base + 1 : 0 })
          }
        }
        if (JSON.stringify(data) !== JSON.stringify(state.data)) {
          revision = await repository.save(state.mode, revision, data)
          set({ data })
          if (state.mode === 'personal') {
            const prefs = data.preferences
            const today = prefs ? localDay(now, prefs.zone) : ''
            const awake = prefs && today && [today, addDays(today, -1)].some((day) => {
              const [start, end] = wakingWindow(day, prefs)
              return now >= start && now < end
            })
            if (prefs?.notifications && awake) {
              const known = new Set(state.data.notifications.map((entry) => entry.id))
              void systemNotifications.permitted().then(async (granted) => {
                if (!granted) return
                for (const notice of nativeBatch(data.notifications.filter((item) => !known.has(item.id)), now)) {
                  await systemNotifications.notify(notice.title, notice.body, notice.path).catch(() => undefined)
                }
              }).catch(() => undefined)
            }
          }
        }
        if (state.mode === 'personal' && data.preferences) lastObservation = now
        success = true
      } catch (error) {
        if (error instanceof RevisionConflict) {
          const latest = await repository.load(state.mode).catch(() => null)
          if (latest) { revision = latest.revision; set({ data: latest.data }) }
        }
        set({ error: error instanceof Error ? error.message : 'The change could not be saved. Please try again.' })
      }
    })
    return success
  },
  tick(force) {
    const { status, mode, mutate } = get()
    if (status !== 'ready' || mode === 'demo') return
    const current = Date.now()
    set({ now: current })
    if (current < lastQueuedTick || current - lastQueuedTick >= (force ? 1000 : 15_000)) {
      lastQueuedTick = current
      void mutate(() => undefined, { background: true })
    }
  },
  clearError: () => set({ error: '' }),
}))
