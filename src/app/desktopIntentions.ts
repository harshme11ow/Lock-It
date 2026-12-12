import { useEffect, useMemo } from 'react'
import { formatTime, localDay } from '../domain/calendar'
import { iso } from '../domain/model'
import { activeDirectives, activeIntentions, minute, reinforcementLabel, upcomingReinforcement, type Signal } from '../domain/reinforcement'
import { desktop, foregroundExecutable, onIntentTray, setIntentPanel, setIntentTray, windowsDesktop } from '../services/native'
import { useWorkspace } from './workspace'

export function useDesktopIntentions() {
  const data = useWorkspace((state) => state.data)
  const personal = useWorkspace((state) => state.mode === 'personal' && state.status === 'ready')
  const clock = useWorkspace((state) => Math.floor(state.now / minute) * minute)
  const mutate = useWorkspace((state) => state.mutate)
  const { settings, device } = data.reinforcement
  const native = desktop && personal && Boolean(data.preferences)
  const foreground = native && windowsDesktop && settings.enabled && device.foreground && Object.keys(device.apps).length > 0
  const snapshot = useMemo(() => {
    const prefs = data.preferences
    if (!native || !prefs) return null
    const store = data.reinforcement
    const directives = activeDirectives(store)
    const upcoming = upcomingReinforcement(data, clock)
    const actions = activeIntentions(store)
    const current = actions.find((item) => item.id === upcoming?.intentionId) ?? actions[0]
    const directive = directives.find((item) => item.id === current?.directiveId) ?? directives.find((item) => item.pinned)
    const today = localDay(clock, prefs.zone)
    const attempt = store.attempts.find((item) => item.day === today && item.result === 'pending')
    const challenge = store.challenges.find((item) => item.id === attempt?.challengeId)
    const time = upcoming ? formatTime(upcoming.due, prefs) : ''
    const status = !settings.enabled ? 'Reminders off' : device.quiet ? 'Quiet mode' :
      settings.pausedUntil && Date.parse(settings.pausedUntil) > clock ? 'Reminders paused' : 'Reminders active'
    return { summary: `${directives.length} directives · ${status === 'Reminders active' && time ? time : status}`,
      action: current?.action ?? 'No intention selected', directive: directive?.title ?? '',
      minimum: current?.minimum.slice(0, 200) ?? '', challenge: challenge?.title ?? '',
      next: upcoming ? time + ' · ' + reinforcementLabel(store, upcoming) : 'No reminder scheduled', status }
  }, [clock, data, device.quiet, native, settings.enabled, settings.pausedUntil])
  const summary = snapshot?.summary ?? ''
  const panel = snapshot ? JSON.stringify({ action: snapshot.action, directive: snapshot.directive,
    minimum: snapshot.minimum, challenge: snapshot.challenge, next: snapshot.next, status: snapshot.status }) : 'null'

  useEffect(() => {
    if (desktop) void setIntentTray(native && device.tray, summary).catch(() => undefined)
  }, [native, device.tray, summary])
  useEffect(() => {
    if (desktop) void setIntentPanel(JSON.parse(panel)).catch(() => undefined)
  }, [panel])
  useEffect(() => {
    if (!native) return
    return onIntentTray((id) => {
      if (id !== 'ire-pause' && id !== 'ire-quiet') return
      void mutate((draft, now) => {
        if (!draft.reinforcement.device.tray) return
        if (id === 'ire-pause') draft.reinforcement.settings.pausedUntil = iso(now + 60 * minute)
        else draft.reinforcement.device.quiet = !draft.reinforcement.device.quiet
      })
    })
  }, [mutate, native])
  useEffect(() => {
    if (!foreground) return
    let previous: string | null | undefined
    let ended = false
    let busy = false
    async function observe() {
      if (busy) return
      busy = true
      try {
        const current = await foregroundExecutable()
        if (ended || current === previous) return
        previous = current
        if (!current) return
        const state = useWorkspace.getState()
        if (state.mode !== 'personal' || !state.data.reinforcement.device.foreground) return
        const store = state.data.reinforcement
        const signals: Signal[] = activeIntentions(store).filter((item) => item.trigger === 'foreground' && store.device.apps[item.id] === current)
          .map((item) => ({ kind: 'foreground', key: 'foreground', intentionId: item.id }))
        if (signals.length) await mutate(() => undefined, { background: true, signals })
      } catch { /* Foreground details may be unavailable for protected processes. */ }
      finally { busy = false }
    }
    void observe()
    const interval = window.setInterval(() => void observe(), 3500)
    return () => { ended = true; window.clearInterval(interval) }
  }, [foreground, mutate])
}
