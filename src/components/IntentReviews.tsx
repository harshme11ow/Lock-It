import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useWorkspace } from '../app/workspace'
import { addDays, formatDay } from '../domain/calendar'
import { iso, stableId } from '../domain/model'
import { activeDirectives, activeIntentions, openOpportunity, respondToCue, reviewTitles } from '../domain/reinforcement'
import { reviewKinds, type ReviewKind } from '../domain/reinforcementModel'
import { adjustmentFor, behavioralStats, journey, nextDayChecklist, reviewQuestions } from '../domain/reinforcementReview'
import { optionalCoach } from '../services/ai'
import { todayInWorkspace } from './IntentSchedule'
import { Button, ErrorText, Field, PanelTitle } from './ui'

export function IntentReviews({ initial = 'morning', opportunityId }: { initial?: ReviewKind; opportunityId?: string }) {
  const [kind, setKind] = useState(initial)
  const { data, now } = useWorkspace()
  const entry = data.reinforcement.opportunities.find((item) => item.id === opportunityId)
  const today = todayInWorkspace(data, now)
  const day = kind === initial && entry ? entry.day : today
  return <section className="panel intent-panel">
    <PanelTitle title="Intention reviews" />
    <div className="intent-tabs" role="group" aria-label="Type of review">{reviewKinds.map((item) => <Button key={item} tone={kind === item ? 'secondary' : 'quiet'} aria-pressed={kind === item} onClick={() => setKind(item)}>{reviewTitles[item]}</Button>)}</div>
    <ReviewForm key={kind + day} kind={kind} day={day} opportunityId={kind === initial ? entry?.id : undefined} />
  </section>
}

function ReviewForm({ kind, day, opportunityId }: { kind: ReviewKind; day: string; opportunityId?: string }) {
  const { data, mutate, now } = useWorkspace()
  const store = data.reinforcement
  const saved = store.reviews.find((item) => item.day === day && item.kind === kind)
  const [answers, setAnswers] = useState(saved?.answers ?? reviewQuestions[kind].map(() => ''))
  const [decision, setDecision] = useState(saved?.decision ?? 'pending')
  const [adjustment, setAdjustment] = useState(saved?.adjustment ?? '')
  const [message, setMessage] = useState('')
  const [coach, setCoach] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const week = kind === 'weekly' ? behavioralStats(data, addDays(day, -6), day) : undefined
  const reason = week?.reasons[0]?.label
  const proposal = adjustmentFor(reason as Parameters<typeof adjustmentFor>[0])
  const priorities = data.plans.find((plan) => plan.day === day)?.commitments.map((item) => item.title) ??
    data.tasks.filter((item) => item.day === day && !item.deletedAt && item.status !== 'Completed').map((item) => item.title)
  const preparation = kind === 'evening' ? nextDayChecklist(answers) : []
  const cue = store.opportunities.find((row) => row.id === opportunityId)
  function respond(action: 'acknowledge' | 'snooze' | 'dismiss') {
    void mutate((work, when) => {
      const row = work.reinforcement.opportunities.find((item) => item.id === opportunityId)
      if (row) respondToCue(row, action, when)
    }).then((saved) => { if (saved) setMessage(action === 'snooze' ? 'Review snoozed for ten minutes.' : action === 'dismiss' ? 'Review cue dismissed.' : 'Review cue acknowledged.') })
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    if (await mutate((work, now) => {
      const rows = work.reinforcement.reviews
      const id = stableId('intention-review', kind + ':' + day)
      const record = { id, kind, day, answers: answers.map((answer) => answer.trim()), preparation,
        decision, adjustment: adjustment.trim(), updatedAt: iso(now) }
      const existing = rows.find((row) => row.id === id)
      if (existing) Object.assign(existing, record)
      else rows.push(record)
      const entry = opportunityId ? work.reinforcement.opportunities.find((item) => item.id === opportunityId) : openOpportunity(work, kind, now)
      if (entry) { entry.status = 'reported'; entry.reportedAt = iso(now) }
    })) setMessage('Review saved.')
  }
  async function askCoach() {
    if (!data.preferences) return
    setBusy(true); setError(''); setCoach('')
    try {
      const prompt = reviewQuestions[kind].map((question, index) => `${question}\n${answers[index] ?? ''}`).join('\n\n')
      const provider = optionalCoach(data.preferences)
      setCoach(await (kind === 'weekly' ? provider.generateWeeklyReview(prompt) : provider.generateDailyDebrief(prompt)))
    } catch { setError('The coach could not provide a suggestion. You can still save your review.'); }
    finally { setBusy(false) }
  }

  return <form onSubmit={save} className="intent-form">
    <p className="muted">{formatDay(day)}{kind === 'weekly' && ' · Previous seven days through this date'}</p>
    {cue && cue.status !== 'reported' && <div className="button-row">
      <Button tone="secondary" disabled={Boolean(cue.acknowledgedAt)} onClick={() => respond('acknowledge')}>Acknowledge cue</Button>
      <Button tone="quiet" disabled={Date.parse(cue.expiresAt) <= now} onClick={() => respond('snooze')}>Snooze 10 minutes</Button>
      <Button tone="quiet" onClick={() => respond('dismiss')}>Dismiss cue</Button>
    </div>}
    {kind === 'morning' && <div className="intent-tip"><strong>Today’s priorities</strong><ul>{priorities.slice(0, 3).map((title, index) => <li key={index}>{title}</li>)}</ul>
      <p>{activeDirectives(store).slice(0, 3).map((item) => item.title).join(' · ')}</p><Link to="/">Open daily plan</Link></div>}
    {kind === 'midday' && <div className="intent-tip"><strong>Choose an intention for right now</strong><p>{activeIntentions(store).slice(0, 3).map((item) => item.action).join(' · ') || 'You can write your next action below.'}</p><Link to="/check-ins">Open regular check-ins</Link></div>}
    {week && <div className="intent-tip"><strong>Patterns from your reports</strong>
      <p>Timely awareness {week.awareness.count}/{week.awareness.total || '—'} · Completed after timely awareness {week.execution.count}/{week.execution.total || '—'} · Forgotten {week.forgotten.reduce((sum, item) => sum + item.count, 0)} · Reminder fatigue signals {week.fatigue}</p>
      {week.rows.length === 0 && <p>Record a few intention check-ins to reveal patterns.</p>}
      {proposal && <p>{proposal}</p>}<Link to="/intentions?tab=analytics">See behavioral analytics</Link></div>}
    {reviewQuestions[kind].map((question, index) => <Field key={question} label={question}><textarea rows={2} maxLength={kind === 'evening' && index >= 3 ? 1900 : 2000} value={answers[index] ?? ''} onChange={(e) => setAnswers(reviewQuestions[kind].map((_, position) => position === index ? e.target.value : answers[position] ?? ''))} /></Field>)}
    {preparation.length > 0 && <div className="intent-tip"><strong>Tomorrow’s preparation checklist</strong><ul>{preparation.map((item) => <li key={item}>{item}</li>)}</ul><Link to="/intentions?tab=external">Export checklist</Link></div>}
    {kind === 'weekly' && <><Field label="Decision about the adjustment"><select value={decision} onChange={(e) => {
      const value = e.target.value as typeof decision
      setDecision(value); if (value === 'accepted' && proposal) setAdjustment(proposal)
    }}><option value="pending">Decide later</option><option value="accepted">Accept</option><option value="modified">Modify</option><option value="rejected">Reject</option></select></Field>
      <Field label="Adjustment to try" hint="This saves your decision with the review. Edit the rule or schedule when you want to apply it."><textarea maxLength={2000} rows={2} value={adjustment} onChange={(e) => setAdjustment(e.target.value)} /></Field></>}
    <div className="button-row"><Button type="submit">Save review</Button>{data.preferences?.ai.provider === 'ollama' && <Button tone="secondary" disabled={busy || !answers.some((answer) => answer.trim())} onClick={() => void askCoach()}>{busy ? 'Asking coach…' : 'Share these answers with Ollama'}</Button>}</div>
    <output>{message}</output><ErrorText>{error}</ErrorText>{coach && <div className="intent-tip"><strong>Coach suggestion</strong><p>{coach}</p></div>}
  </form>
}

export function ExternalMemoryJourney() {
  const { data, mutate } = useWorkspace()
  const { journey: completed, journeySkipped: skipped } = data.reinforcement.settings
  function mark(index: number, skip: boolean) {
    void mutate((work) => {
      const settings = work.reinforcement.settings
      settings.journey = settings.journey.filter((step) => step !== index)
      settings.journeySkipped = settings.journeySkipped.filter((step) => step !== index)
      if (skip) settings.journeySkipped.push(index)
      else settings.journey.push(index)
    })
  }
  return <details className="panel intent-panel"><summary>Build Your External Memory System</summary>
    <p className="muted">Try one step per day over 14 days. Move faster, skip steps, or pick up where you left off.</p>
    <ol className="intent-list intent-journey">{journey.map(([title, description, tab], index) => <li key={title}>
      <div><h3><Link to={'/intentions?tab=' + tab}>{title}</Link></h3><p>{description}</p></div>
      {completed.includes(index + 1) ? <small>Complete</small> : skipped.includes(index + 1) ? <Button tone="quiet" onClick={() => mark(index + 1, false)}>Mark complete</Button> :
        <div className="button-row"><Button tone="secondary" onClick={() => mark(index + 1, false)}>Complete</Button><Button tone="quiet" onClick={() => mark(index + 1, true)}>Skip</Button></div>}
    </li>)}</ol>
    <div className="button-row"><Button tone="secondary" onClick={() => void mutate((work) => {
      work.reinforcement.settings.journeySkipped = journey.map((_, index) => index + 1).filter((step) => !completed.includes(step))
    })}>Finish journey early</Button><Button tone="quiet" onClick={() => void mutate((work) => {
      work.reinforcement.settings.journey = []; work.reinforcement.settings.journeySkipped = []
    })}>Repeat journey</Button></div>
  </details>
}
