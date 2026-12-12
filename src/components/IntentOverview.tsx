import { Compass } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useWorkspace } from '../app/workspace'
import { formatDay, formatTime } from '../domain/calendar'
import { defaultPreferences } from '../domain/model'
import { activeDirectives, activeIntentions, reinforcementLabel, upcomingReinforcement } from '../domain/reinforcement'
import { todayInWorkspace } from './IntentSchedule'
import { PanelTitle } from './ui'

export function IntentOverview({ compact = false }: { compact?: boolean }) {
  const { data, now } = useWorkspace()
  const prefs = data.preferences ?? defaultPreferences()
  const store = data.reinforcement
  const day = todayInWorkspace(data, now)
  const pinned = activeDirectives(store).filter((item) => item.pinned)
  const next = upcomingReinforcement(data, now)
  const active = activeIntentions(store)
  const pending = store.opportunities.filter((row) => row.day === day && ['scheduled', 'snoozed', 'acknowledged'].includes(row.status))
  const recent = store.opportunities.filter((row) => row.day === day && !row.review).slice(-8).reverse()
  const firstPending = pending.find((row) => row.intentionId && active.some((item) => item.id === row.intentionId))
  const current = active.find((item) => item.id === firstPending?.intentionId || item.id === next?.intentionId) ?? active[0]
  const attempt = store.attempts.find((entry) => entry.day === day && entry.result === 'pending')
  const challenge = store.challenges.find((item) => item.id === attempt?.challengeId)
  const reviewDue = pinned.filter((item) => item.reviewDay && item.reviewDay <= day)
  const paused = store.device.quiet || Boolean(store.settings.pausedUntil && Date.parse(store.settings.pausedUntil) > now)
  return <section className="panel intent-panel intent-overview">
    <PanelTitle title={compact ? 'Intentions' : 'Your next action'} icon={<Compass size={17} />}>
      {compact ? <Link className="button button-quiet" to="/intentions">{active.length || pinned.length ? 'Open intentions' : 'Set up Intentions'}</Link> : <Link to="/intentions?tab=schedule">Schedule</Link>}
    </PanelTitle>
    {pinned.length > 0 && <ul className="intent-pins">{pinned.slice(0, 5).map((item) => <li key={item.id}>{item.icon && item.icon + ' '}{item.title}</li>)}</ul>}
    <div className="intent-overview-details">
      <div><small>Current intention</small><strong>{current?.action || 'Choose a behavior to remember'}</strong>{current?.minimum && <p>{current.minimum}</p>}</div>
      <div><small>Next reminder</small><strong>{!store.settings.enabled ? 'Reminders off' : paused ? 'Paused' : next ? formatTime(next.due, prefs) + ' · ' + reinforcementLabel(store, next) : 'No reminder scheduled'}</strong></div>
      {challenge && <div><small>Today’s challenge</small><Link to="/intentions?tab=training">{challenge.title}</Link></div>}
    </div>
    <div className="button-row intent-actions">
      {firstPending && <Link className="button button-secondary" to={'/intentions?event=' + firstPending.id}>Open current cue</Link>}
      {current && <Link className="button button-quiet" to="/intentions?quick=1">Log intention</Link>}
      {!current && !compact && <Link className="button button-secondary" to="/intentions?tab=intentions">Create an intention</Link>}
    </div>
    {!compact && <>
      {reviewDue.length > 0 && <p>Directives to revisit: {reviewDue.map((item) => item.title).join(', ')}. <Link to="/intentions?tab=directives">Review directives</Link></p>}
      {recent.length > 0 && <div className="intent-list"><h3>Today’s check-in history</h3>{recent.map((item) => <article key={item.id}>
        <div><Link to={'/intentions?event=' + item.id}>{reinforcementLabel(store, item)}</Link><p>{formatDay(item.day)} · {item.status} · Awareness {item.awareness} · Execution {item.execution}</p></div>
      </article>)}</div>}
    </>}
  </section>
}
