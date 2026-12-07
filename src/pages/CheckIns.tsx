import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { AlarmClock, ArrowRight, CalendarClock, Check as CheckIcon, Clock3, ListChecks, MessageSquareCheck, Plus, RotateCcw, Sparkles } from 'lucide-react'
import { useWorkspace } from '../app/workspace'
import { Button, Empty, ErrorText, Field, Heading, Modal, PanelTitle } from '../components/ui'
import { atLocal, formatDay, formatTime, localDay, localTime } from '../domain/calendar'
import { confirmRecovery, deferCheck, openCheck, saveResponse } from '../domain/checkins'
import { instant, iso, outcomes, type Answers, type Check } from '../domain/model'
import { evaluateRules, optionalCoach, responseQuestions, withFallback } from '../services/ai'

function toLocal(value: string | null, zone: string) {
  if (!value) return ''
  return localDay(instant(value), zone) + 'T' + localTime(instant(value), zone)
}

function asInstant(value: string, zone: string) {
  return value ? iso(atLocal(value.slice(0, 10), value.slice(11, 16), zone)) : ''
}

function ResponseForm({ check, close, recover }: { check: Check; close: () => void; recover: (check: Check) => void }) {
  const { data, mutate } = useWorkspace()
  const prefs = data.preferences!
  const task = data.tasks.find((entry) => entry.id === check.taskId)
  const [answers, setAnswers] = useState<Answers>(check.answers ?? { outcome: 'Completed', detail: '', result: '', next: '', when: '' })
  const [markTask, mark] = useState(Boolean(task && !task.deletedAt && task.status !== 'Completed'))
  const [followUp, setFollowUp] = useState(check.followUp)
  const [feedback, setFeedback] = useState('')
  const [review, setReview] = useState(false)
  const [correction, setCorrection] = useState('')
  const [busy, setBusy] = useState(false)
  const [coachBusy, setCoachBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const controller = useRef<AbortController | null>(null)
  useEffect(() => () => controller.current?.abort(), [])
  const questions = responseQuestions[answers.outcome]

  async function submit() {
    setError('')
    const rules = evaluateRules(answers, prefs)
    const override = review && correction.trim()
    const clarification = override ? null : rules.followUpQuestion
    setBusy(true)
    const success = await mutate((draft, now) => saveResponse(draft, check.id, answers, clarification, now,
      { markTask, correction: override || undefined }))
    setBusy(false)
    if (!success) { setError(useWorkspace.getState().error); return }
    setFollowUp(clarification ?? '')
    setFeedback(rules.feedback)
    setSaved(!clarification)
    if (!override && prefs.ai.provider === 'ollama') {
      controller.current?.abort()
      const request = new AbortController()
      controller.current = request
      setCoachBusy(true)
      try {
        const advisory = await withFallback(() => optionalCoach(prefs).evaluateResponse(answers, prefs, request.signal), rules, request.signal)
        if (!request.signal.aborted && advisory !== rules) {
          setFeedback(advisory.feedback + (advisory.followUpQuestion ? ' ' + advisory.followUpQuestion : ''))
        }
      } catch { /* Cancellation closes the advisory request. */ }
      finally { if (!request.signal.aborted) setCoachBusy(false) }
    }
  }

  return <Modal title={task?.title ?? 'Progress check-in'} close={close}>
    <form className="dialog-body form-stack" onSubmit={(event) => { event.preventDefault(); void submit() }}>
      {task?.criteria && <p className="callout">Completion criteria · {task.criteria}</p>}
      {saved ? <div className="success-box"><CheckIcon size={19} /><div><strong>Check-in recorded</strong><p>{feedback}</p></div></div> : <>
        <Field label="How did the commitment go?"><select value={answers.outcome} onChange={(event) => setAnswers({ ...answers, outcome: event.target.value as Answers['outcome'] })}>{outcomes.map((entry) => <option key={entry}>{entry}</option>)}</select></Field>
        <Field label={questions[0]}><textarea rows={2} value={answers.detail} maxLength={4000} onChange={(event) => setAnswers({ ...answers, detail: event.target.value })} /></Field>
        <Field label={questions[1]}><textarea rows={2} value={answers.result} maxLength={4000} onChange={(event) => setAnswers({ ...answers, result: event.target.value })} /></Field>
        <Field label={questions[2]}><textarea rows={2} value={answers.next} maxLength={4000} onChange={(event) => setAnswers({ ...answers, next: event.target.value })} /></Field>
        {answers.outcome !== 'Completed' && <Field label="When will you start?"><input type="datetime-local" value={toLocal(answers.when, prefs.zone)} onChange={(event) => setAnswers({ ...answers, when: asInstant(event.target.value, prefs.zone) })} /></Field>}
        {task && !task.deletedAt && answers.outcome === 'Completed' && <label className="checkbox-row"><input type="checkbox" checked={markTask} onChange={(event) => mark(event.target.checked)} /> Also mark the linked task complete</label>}
        {followUp && <div className="callout" role="status"><strong>Could you clarify?</strong><p>{followUp}</p></div>}
        {feedback && <p className="muted">{feedback}</p>}
        {(followUp || check.status === 'submitted') && !review && <button type="button" className="text-action" onClick={() => setReview(true)}>Review or correct this response <ArrowRight size={14} /></button>}
        {review && <Field label="Why should this response be accepted or corrected?"><textarea rows={2} required maxLength={4000} value={correction} onChange={(event) => setCorrection(event.target.value)} /></Field>}
      </>}
      {coachBusy && <p role="status" className="muted">Getting optional coaching feedback…</p>}
      <ErrorText>{error}</ErrorText>
      <div className="button-row end">
        {saved ? <><Button tone="secondary" onClick={close}>Done</Button>{['Missed', 'Partial', 'Rescheduled'].includes(answers.outcome) && !data.recovery.some((entry) => entry.checkId === check.id) && <Button onClick={() => recover({ ...check, answers })}><RotateCcw size={16} /> Plan recovery</Button>}</>
          : <><Button tone="quiet" onClick={close}>Close</Button><Button type="submit" disabled={busy || (check.status === 'submitted' && (!review || !correction.trim()))}>{busy ? 'Saving…' : followUp ? 'Submit clarification' : 'Submit check-in'}</Button></>}
      </div>
    </form>
  </Modal>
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
  async function start(taskId?: string) {
    let opened = ''
    if (await mutate((draft, when) => { opened = openCheck(draft, when, taskId ?? null) })) setParams({ id: opened })
  }
  return <>
    <Heading title="Check-Ins" description="Record what happened, clarify the outcome, and choose a next action."><Button onClick={() => void start()}><Plus size={17} /> Check in now</Button></Heading>
    <div className="content-grid">
      <section className="panel padded-panel">
        <PanelTitle title="Check-in schedule" icon={<CalendarClock size={18} />}><input className="compact-input" aria-label="Check-in date" type="date" value={day} onChange={(event) => setDay(event.target.value || today)} /></PanelTitle>
        <p className="panel-description">Check-ins for {formatDay(day, { month: 'long', day: 'numeric' })}.</p>
        {!entries.length && <Empty title="No check-ins on this date" icon={<MessageSquareCheck size={21} />}>Start one now or update your schedule in Settings.</Empty>}
        <div className="history-list">{entries.map((entry) => {
          const task = data.tasks.find((item) => item.id === entry.taskId)
          const missed = entry.status !== 'submitted' && entry.eligible && instant(entry.at) + entry.grace * 60_000 <= now
          return <div key={entry.id}>
            {entry.status === 'submitted' ? <CheckIcon size={17} /> : <Clock3 size={17} />}
            <span><strong>{task?.title ?? (entry.recoveryId ? 'Recovery follow-up' : 'Daily progress check-in')}</strong>
              <small>{formatTime(entry.at, prefs)} · {entry.status === 'submitted' ? 'Submitted' : entry.status === 'clarify' ? 'Clarification requested' : missed ? 'Past grace period' : entry.required ? 'Required' : 'Optional'}</small></span>
            {entry.status === 'pending' && !missed && <button type="button" className="icon-button" aria-label="Snooze check-in" onClick={() => void mutate((draft, when) => deferCheck(draft, entry.id, when))}><AlarmClock size={17} /></button>}
            <Button tone="secondary" onClick={() => setParams({ id: entry.id })}>{entry.status === 'submitted' ? 'Review' : 'Respond'}</Button>
          </div>
        })}</div>
      </section>
      <section className="panel padded-panel">
        <PanelTitle title="Recovery plans" icon={<RotateCcw size={17} />} />
        {!data.recovery.length && <Empty title="No recovery actions yet" icon={<ListChecks size={21} />}>A missed or partial check-in can become a scheduled recovery action.</Empty>}
        <div className="history-list">{[...data.recovery].reverse().map((entry) => <div key={entry.id}><Sparkles size={17} /><span><strong>{entry.action}</strong><small>{formatDay(localDay(instant(entry.due), prefs.zone))} · {formatTime(entry.start, prefs)} – {formatTime(entry.due, prefs)}</small></span>
          {entry.completedAt ? <span className="status-label state-completed">Done</span> : <Button tone="secondary" onClick={() => void mutate((draft, when) => {
            const item = draft.recovery.find((plan) => plan.id === entry.id)
            if (item) item.completedAt = iso(when)
          })}>Mark done</Button>}</div>)}</div>
        {data.recovery.length > 0 && <p className="panel-description">{data.recovery.filter((item) => item.completedAt).length} of {data.recovery.length} recovery actions completed.</p>}
      </section>
    </div>
    {current && !recovery && <ResponseForm key={current.id} check={current} close={() => setParams({})} recover={(entry) => { setRecovery(entry); setParams({}) }} />}
    {recovery && <RecoveryForm check={recovery} close={() => setRecovery(null)} />}
  </>
}
