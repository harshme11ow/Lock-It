import { instant, iso, newId, type FocusSession, type Workspace } from './model'

export function elapsedFocus(session: FocusSession, now: number) {
  const elapsed = session.elapsed + (session.resumedAt ? Math.max(0, now - instant(session.resumedAt)) : 0)
  return session.target ? Math.min(elapsed, session.target) : elapsed
}

export function startFocus(workspace: Workspace, taskId: string | null, mode: FocusSession['mode'], minutes: number, now: number) {
  if (workspace.sessions.some((entry) => !entry.endedAt)) throw new Error('Finish the current focus session first.')
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 240) throw new Error('Enter a duration from 1 to 240 minutes.')
  workspace.sessions.push({ id: newId(), taskId, mode, startedAt: iso(now), resumedAt: iso(now),
    elapsed: 0, target: mode === 'Stopwatch' ? 0 : mode === 'Pomodoro' ? 25 * 60_000 : minutes * 60_000,
    endedAt: null, reflection: '' })
}

export function toggleFocus(session: FocusSession, now: number) {
  if (session.endedAt) return
  if (session.resumedAt) { session.elapsed = elapsedFocus(session, now); session.resumedAt = null }
  else session.resumedAt = iso(now)
}

export function finishFocus(session: FocusSession, now: number, reflection: string) {
  if (session.endedAt) return
  session.elapsed = elapsedFocus(session, now)
  session.resumedAt = null
  session.endedAt = iso(now)
  session.reflection = reflection.trim().slice(0, 4000)
}
