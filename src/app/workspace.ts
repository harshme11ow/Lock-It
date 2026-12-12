import { create } from 'zustand'
import { addDays, localDay } from '../domain/calendar'
import { demoWorkspace } from '../domain/demo'
import { elapsedFocus, finishFocus } from '../domain/focus'
import { emptyWorkspace, instant, iso, newId, type Workspace } from '../domain/model'
import { nativeBatch, queueNotifications } from '../domain/notifications'
import { liveChecks, schedulerWasInterrupted, wakingWindow } from '../domain/scheduling'
import { recordScores } from '../domain/scoring'
import { expandRecurring } from '../domain/tasks'
import { setQuickAdd, setTray, systemNotifications, windowsDesktop, windowsLoginLaunch } from '../services/native'
import { repository, RevisionConflict, type WorkspaceMode } from '../services/database'
import { captureSyncChanges, preserveEditedSetupProfile } from '../domain/piSync'
import { canSendDesktopCue, minute, reconcileReinforcement, workspaceSignals, type Signal } from '../domain/reinforcement'

type Mutation = (data: Workspace, now: number) => void
interface WorkspaceStore {
  data: Workspace
  mode: WorkspaceMode
  now: number
  status: 'loading' | 'ready' | 'failed'
  error: string
  load: (mode?: WorkspaceMode) => Promise<void>
  mutate: (change: Mutation, options?: { remote?: boolean; background?: boolean; piRemote?: boolean; signals?: Signal[] }) => Promise<boolean>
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

function observationFor(data: Workspace) {
  return { lastAt: lastObservation ?? (data.schedulerObservedAt ? instant(data.schedulerObservedAt) : null),
    reopening: lastObservation === null }
}

function reconcile(data: Workspace, now: number) {
  if (!data.preferences) return
  expandRecurring(data, localDay(now, data.preferences.zone), now)
  const prior = data.schedulerObservedAt ? instant(data.schedulerObservedAt) : null
  const eventsBefore = data.scoreEvents.length
  liveChecks(data, now, observationFor(data))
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
  async load(mode) {
    const remembered = localStorage.getItem('lock-it-mode')
    const choice = mode ?? (remembered === 'personal' || (remembered !== 'demo' && windowsDesktop) ? 'personal' : 'demo')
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
    if (choice === 'personal') {
      const signals: Signal[] = [{ kind: 'startup', key: 'startup' }]
      if (windowsDesktop && await windowsLoginLaunch().catch(() => false)) signals.push({ kind: 'login', key: 'login' })
      await get().mutate(() => undefined, { background: true, signals })
    }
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
        // A task edit or response can finalize yesterday's score on the first action
        // after resume. Adjust availability before those commands read its check-ins.
        const observation = observationFor(data)
        if (state.mode === 'personal' && !options?.background && !options?.piRemote && schedulerWasInterrupted(now, observation)) {
          liveChecks(data, now, observation)
        }
        change(data, now)
        if (state.mode === 'personal') {
          if (data.syncAccount && data.piSync) throw new Error('Choose one personal workspace synchronization provider.')
          if (data.syncAccount && data.preferences) data.preferences.piSetup = 'off'
          preserveEditedSetupProfile(state.data, data)
          if (!options?.piRemote) {
            reconcile(data, now)
            const signals = data.reinforcement.settings.enabled ? workspaceSignals(state.data, data) : []
            if (lastObservation !== null && now - lastObservation >= 20 * minute)
              signals.push({ kind: 'resume', key: 'resume' })
            reconcileReinforcement(data, now, [...signals, ...(options?.signals ?? [])])
            captureSyncChanges(state.data, data, now)
          }
        }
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
            if (prefs && (prefs.notifications && awake || canSendDesktopCue(data))) {
              const known = new Set(state.data.notifications.map((entry) => entry.id))
              const latest = new Set(data.reinforcement.device.deliveries.filter((entry) => entry.at === iso(now)
                && entry.channel === 'desktop').map((entry) => entry.id))
              void systemNotifications.permitted().then(async (granted) => {
                if (!granted) return
                const current = get()
                if (current.mode !== 'personal') return
                const sync = current.data.piSync
                const otherDevice = sync?.enabled && sync.preferredReminder && sync.preferredReminder !== sync.deviceId
                  && sync.lastSync && navigator.onLine && now - instant(sync.lastSync) < sync.interval * 4000
                const fresh = data.notifications.filter((item) => !known.has(item.id))
                const regular = prefs.notifications && awake ? nativeBatch(fresh.filter((item) => item.group !== 'Intentions'), now) : []
                const cues = canSendDesktopCue(current.data) && current.data.reinforcement.settings.enabled &&
                  !current.data.reinforcement.device.quiet ? fresh.filter((item) =>
                    item.group === 'Intentions' && latest.has(item.path.split('=')[1])) : []
                for (const notice of [...regular, ...cues]) {
                  if (otherDevice && notice.path.startsWith('/check-ins?')) continue
                  await systemNotifications.notify(notice.title, notice.body, notice.path).catch(() => undefined)
                }
              }).catch(() => undefined)
            }
          }
        }
        if (state.mode === 'personal' && data.preferences && !options?.piRemote) lastObservation = now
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
