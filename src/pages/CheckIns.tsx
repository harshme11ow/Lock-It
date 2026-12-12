import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { AlarmClock, CalendarClock, Check as CheckIcon, Clock3, ListChecks, MessageSquareCheck, Plus, RotateCcw, Sparkles } from 'lucide-react'
import { useWorkspace } from '../app/workspace'
import { Button, Empty, ErrorText, Field, Heading, Modal, PanelTitle } from '../components/ui'
import { atLocal, formatDay, formatTime, localDay, localTime } from '../domain/calendar'
import { confirmRecovery, deferCheck, openCheck } from '../domain/checkins'
import { instant, iso, type Check } from '../domain/model'
import { CheckInChat } from '../components/CheckInChat'
import { rememberObservation } from '../domain/coachContext'
import { checkRecoverableFor, penaltyDeadline } from '../domain/scheduling'

function toLocal(value: string | null, zone: string) {
  if (!value) return ''
  return localDay(instant(value), zone) + 'T' + localTime(instant(value), zone)
}

function asInstant(value: string, zone: string) {
  return value ? iso(atLocal(value.slice(0, 10), value.slice(11, 16), zone)) : ''
}

function RecoveryForm({ check, close }: { check: Check; close: () => void }) {
  const { data, now, mutate } = useWorkspace()
  const prefs = data.preferences!
  const startDefault = check.answers?.when && instant(check.answers.when) > now ? check.answers.when : iso(now + 15 * 60_000)
  const [obstacle, setObstacle] = useState(check.answers?.detail ?? '')
  const [action, setAction] = useState(check.answers?.next.slice(0, 150) ?? '')
  const [achievable, setAchievable] = useState(true)
  const [start, setStart] = useState(toLocal(startDefault, prefs.zone))
  const [due, setDue] = useState(toLocal(iso(instant(startDefault) + 30 * 60_000), prefs.zone))
  const [error, setError] = useState('')
  return <Modal title="Plan a recovery action" close={close}><form className="dialog-body form-stack" onSubmit={(event) => {
    event.preventDefault()
    void mutate((draft, when) => confirmRecovery(draft, {
      taskId: check.taskId, checkId: check.id, obstacle, achievable, action,
      start: asInstant(start, prefs.zone), due: asInstant(due, prefs.zone),
    }, when)).then((ok) => { if (ok) close(); else setError(useWorkspace.getState().error) })
  }}>
    <Field label="What prevented completion?"><textarea required rows={2} maxLength={4000} value={obstacle} onChange={(event) => setObstacle(event.target.value)} /></Field>
    <label className="checkbox-row"><input type="checkbox" checked={achievable} onChange={(event) => setAchievable(event.target.checked)} /> The original task is still achievable today</label>
    <Field label="What smaller action can you take?"><input required maxLength={150} value={action} onChange={(event) => setAction(event.target.value)} /></Field>
    <div className="form-grid"><Field label="Start"><input type="datetime-local" required value={start} onChange={(event) => setStart(event.target.value)} /></Field>
      <Field label="Deadline and follow-up"><input type="datetime-local" required value={due} onChange={(event) => setDue(event.target.value)} /></Field></div>
    <ErrorText>{error}</ErrorText><div className="button-row end"><Button tone="quiet" onClick={close}>Cancel</Button><Button type="submit">Schedule recovery</Button></div>
  </form></Modal>
}

export default function CheckIns() {
  const { data, now, mutate } = useWorkspace()
  const prefs = data.preferences!
  const today = localDay(now, prefs.zone)
  const [params, setParams] = useSearchParams()
  const [day, setDay] = useState(today)
  const [recovery, setRecovery] = useState<Check | null>(null)
  const entries = data.checks.filter((entry) => entry.day === day && entry.status !== 'dismissed').sort((a, b) => instant(a.at) - instant(b.at))
  const current = data.checks.find((entry) => entry.id === params.get('id'))
  const selectedRecovery = data.recovery.find((entry) => entry.id === params.get('recovery'))
  const recovered = data.checks.filter((entry) => entry.recoveredAt && !entry.answeredAt && entry.status !== 'dismissed'
    && entry.day !== day && now - instant(entry.at) <= checkRecoverableFor)
  async function finishRecovery(id: string) {
    if (await mutate((draft, when) => {
      const item = draft.recovery.find((plan) => plan.id === id && !plan.completedAt)
      if (item) {
        item.completedAt = iso(when)
        rememberObservation(draft, item.id, 'Recovery follow-through', localDay(when, prefs.zone), when)
      }
    }) && selectedRecovery) setParams({})
  }
  async function start(taskId?: string) {
    let opened = ''
    if (await mutate((draft, when) => { opened = openCheck(draft, when, taskId ?? null) })) setParams({ id: opened })
  }
  return <>
    <Heading title="Check-Ins" description="Record what happened, clarify the outcome, and choose a next action."><Link className="button button-quiet" to="/intentions?quick=1">Intention check-in</Link><Button onClick={() => void start()}><Plus size={17} /> Check in now</Button></Heading>
    <div className="content-grid">
      <section className="panel padded-panel">
        <PanelTitle title="Check-in schedule" icon={<CalendarClock size={18} />}><input className="compact-input" aria-label="Check-in date" type="date" value={day} onChange={(event) => setDay(event.target.value || today)} /></PanelTitle>
        <p className="panel-description">Check-ins for {formatDay(day, { month: 'long', day: 'numeric' })}.</p>
        {recovered.length > 0 && <p className="callout">There {recovered.length === 1 ? 'is one check-in' : 'are ' + recovered.length + ' check-ins'} recovered on an earlier date. <button type="button" className="text-action" onClick={() => setDay(recovered.at(-1)!.day)}>View recovered check-ins</button></p>}
        {!entries.length && <Empty title="No check-ins on this date" icon={<MessageSquareCheck size={21} />}>Start one now or update your schedule in Settings.</Empty>}
        <div className="history-list">{entries.map((entry) => {
          const task = data.tasks.find((item) => item.id === entry.taskId)
          const missed = entry.status !== 'submitted' && entry.eligible && !entry.recoveredAt && penaltyDeadline(entry) <= now
          return <div key={entry.id}>
            {entry.status === 'submitted' ? <CheckIcon size={17} /> : <Clock3 size={17} />}
            <span><strong>{task?.title ?? (entry.recoveryId ? 'Recovery follow-up' : 'Daily progress check-in')}</strong>
              <small>{formatTime(entry.at, prefs)} · {entry.status === 'submitted' ? 'Submitted' : entry.recoveredAt ? 'Recovered · no deduction' : entry.status === 'clarify' ? 'Clarification requested' : missed ? 'Past grace period' : entry.required ? 'Required' : 'Optional'}</small></span>
            {entry.status === 'pending' && !missed && !entry.recoveredAt && <button type="button" className="icon-button" aria-label="Snooze check-in" onClick={() => void mutate((draft, when) => deferCheck(draft, entry.id, when))}><AlarmClock size={17} /></button>}
            <Button tone="secondary" onClick={() => setParams({ id: entry.id })}>{entry.status === 'submitted' ? 'Review' : 'Respond'}</Button>
          </div>
        })}</div>
      </section>
      <section className="panel padded-panel">
        <PanelTitle title="Recovery plans" icon={<RotateCcw size={17} />} />
        {!data.recovery.length && <Empty title="No recovery actions yet" icon={<ListChecks size={21} />}>A missed or partial check-in can become a scheduled recovery action.</Empty>}
        <div className="history-list">{[...data.recovery].reverse().map((entry) => <div key={entry.id}><Sparkles size={17} /><span><strong>{entry.action}</strong><small>{formatDay(localDay(instant(entry.due), prefs.zone))} · {formatTime(entry.start, prefs)} – {formatTime(entry.due, prefs)}</small></span>
          {entry.completedAt ? <span className="status-label state-completed">Done</span> : <Button tone="secondary" onClick={() => void finishRecovery(entry.id)}>Mark done</Button>}</div>)}</div>
        {data.recovery.length > 0 && <p className="panel-description">{data.recovery.filter((item) => item.completedAt).length} of {data.recovery.length} recovery actions completed.</p>}
      </section>
    </div>
    {current && !recovery && <CheckInChat key={current.id} check={current} close={() => setParams({})} recover={(entry) => { setRecovery(entry); setParams({}) }} />}
    {recovery && <RecoveryForm check={recovery} close={() => setRecovery(null)} />}
    {selectedRecovery && <Modal compact title="Recovery reminder" close={() => setParams({})}><div className="dialog-body form-stack">
      <strong>{selectedRecovery.action}</strong><p>Due {formatTime(selectedRecovery.due, prefs)}</p>
      <div className="button-row end">{!selectedRecovery.completedAt && <Button onClick={() => void finishRecovery(selectedRecovery.id)}>Mark done</Button>}<Button tone="secondary" onClick={() => setParams({})}>Close</Button></div>
    </div></Modal>}
  </>
}
