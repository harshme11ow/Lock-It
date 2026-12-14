import { useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Activity, BarChart3, CalendarRange, ChevronRight, Flame, ListChecks, Plus, Timer } from 'lucide-react'
import { useWorkspace } from '../app/workspace'
import { Button, Empty, Field, Heading, Modal, PanelTitle, number } from '../components/ui'
import { addDays, formatDay, formatTime, localDay } from '../domain/calendar'
import { accountability, heatmap, recoveryProgress, recurringDeadlines, scoreTimeline, summarize, windows } from '../domain/analytics'
import { instant } from '../domain/model'
import { excuseHistoricalCommitment } from '../domain/scoring'
import { saveTask } from '../domain/tasks'
import { optionalCoach, withFallback } from '../services/ai'
import { ScoreChart } from './Overview'
import './analytics.css'

const ranges = { Today: 1, 'Last 7 days': 7, 'Last 30 days': 30, 'Last 90 days': 90, Year: 365, 'All time': 0, Custom: 0 } as const
const dow = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const percentage = (done: number, total: number) => total ? Math.round(done * 100 / total) + '%' : '—'
const scoreValue = (value: number | null | undefined) => value == null ? 'Unrated' : number(value) + '%'
const clockHour = (hour: number) => String(hour).padStart(2, '0') + ':00'

export default function Analytics() {
  const { data, now, mutate } = useWorkspace()
  const prefs = data.preferences!
  const today = localDay(now, prefs.zone)
  const [search, setSearch] = useSearchParams()
  const range = Object.keys(ranges).find((key) => key === search.get('range')) as keyof typeof ranges | undefined
  const selectedRange = search.get('range') === 'today' ? 'Today' : range ?? 'Last 7 days'
  const [from, setFrom] = useState(addDays(today, -6))
  const [to, setTo] = useState(today)
  const [rolling, setRolling] = useState(false)
  const [heat, setHeat] = useState<'completed' | 'adhered' | 'focus' | 'missed'>('completed')
  const [eventDay, setEventDay] = useState('')
  const [eventFilter, setEventFilter] = useState('All events')
  const dateControl = useRef<HTMLInputElement>(null)
  const [debrief, setDebrief] = useState(false)
  const [debriefDay, setDebriefDay] = useState(addDays(today, -1))
  const [reflection, setReflection] = useState(() => data.debriefs.find((item) => item.day === addDays(today, -1))
    ?? { day: addDays(today, -1), wins: '', improve: '', tomorrow: '', summary: '' })
  const [review, setReview] = useState<7 | 30 | null>(null)
  const [coaching, setCoaching] = useState(false)
  const [correctionTask, setCorrectionTask] = useState('')
  const [correctionReason, setCorrectionReason] = useState('')
  const [carrying, setCarrying] = useState<string | null>(null)
  const start = selectedRange === 'Custom' ? from : ranges[selectedRange] ? addDays(today, 1 - ranges[selectedRange]) : '0001-01-01'
  const end = selectedRange === 'Custom' ? to : today
  const metrics = summarize(data, start, end)
  const counts = accountability(data, start, end, now)
  const { cells, observedDays } = heatmap(data, start, end)
  const hasActivity = cells.some((row) => row.some((cell) =>
    heat === 'adhered' || heat === 'missed' ? cell.due > 0 : cell[heat] > 0))
  const pattern = windows(cells, observedDays)
  const recurring = recurringDeadlines(data, start, end)
  const categories = [...new Set(metrics.tasks.map((entry) => entry.category))].map((category) => {
    const tasks = metrics.tasks.filter((entry) => entry.category === category)
    return { category, total: tasks.length, complete: tasks.filter((item) => item.completedAt).length }
  })
  const historyDay = eventDay >= start && eventDay <= end ? eventDay : end
  const historyScore = data.scores.find((entry) => entry.day === historyDay)
  const historyPlan = data.plans.find((entry) => entry.day === historyDay)
  const historyStatus = historyPlan?.kind === 'rest' || historyScore?.kind === 'rest' ? 'Rest day'
    : historyScore ? scoreValue(historyScore.value) : 'No score recorded'
  const history = scoreTimeline(data, historyDay)
  const visibleEvents = history.filter((entry) => eventFilter === 'All events' || entry.category === eventFilter).reverse()
  const intraday = history.map((entry) => ({ at: instant(entry.at), value: entry.after }))
  const daily = metrics.scores.flatMap((entry, index, scores) => {
    const prior = scores[index - 1]
    const sample = scores.slice(Math.max(0, index - 6), index + 1)
    const point = { at: instant(entry.day), value: rolling ? sample.reduce((sum, item) => sum + (item.value ?? 0), 0) / sample.length : entry.value }
    return prior && addDays(prior.day, 1) < entry.day ? [{ at: instant(addDays(prior.day, 1)), value: null }, point] : [point]
  })
  const dailyStats = summarize(data, debriefDay, debriefDay)
  const dayScore = data.scores.find((entry) => entry.day === debriefDay)
  const scorePlan = data.plans.find((entry) => entry.day === debriefDay)
  const dayLedger = data.scoreEvents.filter((entry) => entry.day === debriefDay)
  const correctionOptions = scorePlan?.commitments.filter((item) => !data.scoreCorrections.some((entry) => entry.day === debriefDay && entry.taskId === item.taskId)) ?? []
  const outstanding = dailyStats.tasks.filter((entry) => !entry.completedAt)
  const summary = dailyStats.scores.length ? 'Final score ' + number(dayScore?.value) + '%. '
    + dayScore?.completed + ' commitments completed, ' + dayScore?.missed + ' missed. ' + dailyStats.minutes + ' minutes of focus.' : 'No finalized score for this day.'
  const recovery = recoveryProgress(metrics.recovery, now)
  const plottedScores = new Map(daily.map((point) => [point.at, point.value]))
  const scoreDays = data.scores.filter((entry) => entry.day >= start && entry.day <= end && entry.finalAt)
    .sort((a, b) => b.day.localeCompare(a.day))
  const showHistory = (day: string) => {
    setEventDay(day)
    setEventFilter('All events')
    dateControl.current?.focus()
  }

  return <>
    <Heading title="Analytics" description="Review what you committed to, how you followed through, and what to adjust."><Button tone="secondary" onClick={() => setReview(7)}><CalendarRange size={17} /> Weekly review</Button><Button tone="secondary" onClick={() => setReview(30)}>Monthly review</Button><Button onClick={() => setDebrief(true)}><Plus size={17} /> Daily debrief</Button></Heading>
    <div className="analytics-toolbar"><div className="segment analytics-range" role="group" aria-label="Analytics date range">{Object.keys(ranges).map((key) => <button key={key} aria-pressed={key === selectedRange} onClick={() => {
      setSearch({ range: key }, { replace: true })
      setEventDay('')
      setEventFilter('All events')
    }}>{key}</button>)}</div>
      {selectedRange === 'Custom' && <div className="inline-form"><input aria-label="Start date" type="date" value={from} max={to} onChange={(event) => { if (event.target.value && event.target.value <= to) setFrom(event.target.value) }} /><input aria-label="End date" type="date" min={from} max={today} value={to} onChange={(event) => { if (event.target.value >= from && event.target.value <= today) setTo(event.target.value) }} /></div>}</div>
    <section className="stat-strip analytics-stats">
      {[['Average finalized score', metrics.average === null ? '—' : scoreValue(metrics.average), metrics.scores.length + ' rated days'],
        ['Locked commitments completed', counts.committed ? counts.completed + ' / ' + counts.committed : '—', counts.committed ? 'From scored plans' : 'No scored commitments'],
        ['Required check-ins answered', counts.checks ? counts.answered + ' / ' + counts.checks : '—', counts.checks ? 'Eligible check-ins answered or past grace' : 'No eligible check-ins to report'],
        ['Focus recorded', metrics.sessions.length ? metrics.minutes + ' min' : '—', metrics.sessions.length + ' finished sessions']].map(([label, value, detail]) =>
        <div key={label} className="panel stat-card"><div><span>{label}</span><strong>{value}</strong><small className="muted">{detail}</small></div></div>)}
    </section>
    <div className="content-grid analytics-columns">
      <section className="panel padded-panel analytics-panel"><PanelTitle title={selectedRange === 'Today' ? 'Intraday score' : 'Finalized scores'} icon={<Activity size={17} />}>
        {selectedRange !== 'Today' && <label className="checkbox-row"><input type="checkbox" checked={rolling} onChange={(event) => setRolling(event.target.checked)} /> Rolling average</label>}</PanelTitle>
        {selectedRange === 'Today' ? <>
          <p className="panel-description">{historyStatus} · {intraday.length} recorded score events. Event details are in the timeline below.</p>
          {intraday.some((point) => point.value !== null) ? <ScoreChart points={intraday} gradientId="intraday" prefs={prefs} /> : <Empty title="No rated score history today" />}
        </> : <>
          <p className="panel-description">{metrics.scores.length} rated days · {selectedRange === 'All time' ? 'All time' : formatDay(start) + ' – ' + formatDay(end)}. Gaps indicate days without a finalized rating.{rolling && ' The rolling average uses up to seven rated days.'}</p>
          {daily.length ? <ScoreChart points={daily} gradientId="daily" /> : <Empty title="No finalized ratings in this range" icon={<BarChart3 size={21} />} />}
          {scoreDays.length > 0 && <details className="settings-details"><summary>View daily score data</summary>
            <div className="analytics-data"><table><caption>Finalized scores and commitment counts</caption>
              <thead><tr><th scope="col">Score day</th><th scope="col">Final score</th>{rolling && <th scope="col">Rolling average</th>}<th scope="col">Completed</th></tr></thead>
              <tbody>{scoreDays.map((entry) => <tr key={entry.day}>
                <th scope="row"><button type="button" className="text-action" onClick={() => showHistory(entry.day)} aria-label={'View score events for ' + entry.day}>{entry.day}</button></th>
                <td>{entry.kind === 'rest' ? 'Rest day' : scoreValue(entry.value)}</td>
                {rolling && <td>{entry.value !== null ? scoreValue(plottedScores.get(instant(entry.day))) : '—'}</td>}
                <td>{entry.committed ? entry.completed + ' / ' + entry.committed : '—'}</td>
              </tr>)}</tbody>
            </table></div>
          </details>}
        </>}
      </section>
      <section className="panel padded-panel analytics-panel"><PanelTitle title="Task completion by category" icon={<ListChecks size={17} />} />
        {categories.length ? <div className="category-bars">{categories.map((item) => <div key={item.category}><span>{item.category}<b>{item.complete} / {item.total}</b></span><progress max={item.total} value={item.complete} /></div>)}</div> : <Empty title="No categorized tasks" />}
        <div className="metric-grid"><div><Timer size={17} /><b>{metrics.planned}m</b><small>Estimated task time</small></div><div><Flame size={17} /><b>{metrics.minutes}m</b><small>Recorded focus time</small></div></div>
      </section>
    </div>
    <div className="content-grid analytics-columns analytics-section">
      <section className="panel padded-panel analytics-panel">
        <PanelTitle title="Score-event timeline" icon={<Activity size={17} />} />
        <div className="analytics-filters">
          <Field label="Score day"><input ref={dateControl} type="date" value={historyDay} min={start} max={end}
            onChange={(event) => { if (event.target.value >= start && event.target.value <= end) showHistory(event.target.value) }} /></Field>
          <Field label="Event type"><select value={eventFilter} onChange={(event) => setEventFilter(event.target.value)}>
            {['All events', 'Deduction', 'Correction', 'Other event'].map((label) => <option key={label}>{label}</option>)}
          </select></Field>
        </div>
        <p className="panel-description" role="status">
          {historyStatus}
          {historyScore?.value != null && (historyScore.finalAt ? ' finalized' : ' provisional')} · {visibleEvents.length} of {history.length} events
        </p>
        {visibleEvents.length ? <ol className="analytics-events">{visibleEvents.map((event) => <li key={event.id}>
          <details><summary><span><small>{event.category} · <time dateTime={event.at}>{formatDay(localDay(instant(event.at), prefs.zone))} {formatTime(event.at, prefs)}</time></small>
            <strong>{event.cause}</strong></span>
            <b>{event.delta === null ? scoreValue(event.after) : (event.delta > 0 ? '+' : '') + Number(event.delta.toFixed(1)) + ' pts'}</b>
          </summary>
            <div className="analytics-event-details">
              <p>Before {scoreValue(event.before)} → after {scoreValue(event.after)} · Policy v{event.version}</p>
              {event.title && <p>Recorded commitment · {event.title}</p>}
              {event.checkId && <p>Linked to a check-in.</p>}
            </div>
          </details>
        </li>)}</ol> : <Empty title={history.length ? 'No events match this filter' : 'No stored score events for this day'} />}
      </section>
      <section className="panel padded-panel analytics-panel">
        <PanelTitle title="Recovery follow-through" icon={<ListChecks size={17} />} />
        <p className="panel-description">Actions scheduled to start in this range, with their latest recorded completion status.</p>
        {metrics.recovery.length ? <RecoveryBars counts={recovery} total={metrics.recovery.length} /> : <Empty title="No recovery actions scheduled in this range" />}
        <Link className="text-action" to="/check-ins">Open check-ins and recovery <ChevronRight size={14} /></Link>
      </section>
    </div>
    <section className="panel padded-panel analytics-heat analytics-panel">
      <PanelTitle title="Weekly activity heatmap" icon={<CalendarRange size={17} />}>
        <select className="compact-input" aria-label="Heatmap metric" value={heat} onChange={(event) => setHeat(event.target.value as typeof heat)}>
          <option value="completed">Completion events</option><option value="adhered">On-time commitments</option><option value="focus">Focus minutes by start hour</option><option value="missed">Missed deadlines</option>
        </select></PanelTitle>
      {hasActivity ? <div className="heat-scroll" tabIndex={0} role="region" aria-label="Activity by weekday and hour"><table className="heatmap" aria-label="Activity counts"><thead><tr><th scope="col">Day</th>{cells[0].map((_, hour) => <th key={hour} scope="col">{hour % 3 === 0 ? clockHour(hour) : <span className="sr-only">{clockHour(hour)}</span>}</th>)}</tr></thead>
        <tbody>{cells.map((row, day) => <tr key={dow[day]}><th scope="row">{dow[day]}</th>{row.map((cell, hour) => <td key={hour} data-intensity={cell[heat] ? Math.min(4, Math.ceil(cell[heat] / (heat === 'focus' ? 15 : 1))) : 0} title={dow[day] + ' ' + hour + ':00 · ' + cell[heat]}><span className="sr-only">{cell[heat]}</span></td>)}</tr>)}</tbody>
      </table></div> : <Empty title="No recorded activity for this metric in this range" />}
      <p className="panel-description">Hours use {prefs.zone}. Deadline metrics use finalized days with a known task record.</p>
      <DeadlinePatterns pattern={pattern} recurring={recurring} />
    </section>
    <div className="button-row analytics-section"><Link className="button button-quiet" to="/intentions?tab=analytics">View reported Intention outcomes</Link>
      <Link className="button button-quiet" to="/wellness">View wellness trends</Link></div>
    {review && <PeriodReview days={review} close={() => setReview(null)} />}
    {debrief && <Modal title="Daily debrief" close={() => setDebrief(false)}><form className="dialog-body form-stack" onSubmit={(event) => {
      event.preventDefault()
      void mutate((draft) => {
        draft.debriefs = draft.debriefs.filter((item) => item.day !== debriefDay)
        draft.debriefs.push({ ...reflection, day: debriefDay })
      }).then((ok) => { if (ok) setDebrief(false) })
    }}>
      <Field label="Date"><input type="date" value={debriefDay} max={today} onChange={(event) => {
        const day = event.target.value || today
        setDebriefDay(day); setCorrectionTask(''); setCarrying(null); setReflection(data.debriefs.find((item) => item.day === day) ?? { day, wins: '', improve: '', tomorrow: '', summary: '' })
      }} /></Field>
      <p>{reflection.summary || summary}</p>
      <p className="muted">{dailyStats.answered}/{dailyStats.checks.length} check-ins · {dailyStats.recovered}/{dailyStats.recovery.length} recovery actions · {dailyStats.tasks.length - dailyStats.completed.length} unfinished tasks</p>
      {outstanding.length > 0 && debriefDay < today && <details className="settings-details"><summary>Carry forward unfinished tasks</summary><div className="history-list">
        {outstanding.map((entry) => <div key={entry.id}><span>{entry.title}</span><Button tone="secondary" onClick={() => {
          if (carrying !== entry.id) { setCarrying(entry.id); return }
          void mutate((draft, when) => { saveTask(draft, { ...entry, day: today, recurrence: 'none' }, when, entry.id) }).then((ok) => { if (ok) setCarrying(null) })
        }}>{carrying === entry.id ? 'Confirm move to today' : 'Move to today'}</Button></div>)}
      </div></details>}
      {!!dayLedger.length && <details className="settings-details"><summary>Score history</summary><div className="history-list">
        {[...dayLedger].reverse().map((entry) => <div key={entry.id}><span><strong>{entry.cause}</strong><small>{formatDay(localDay(instant(entry.at), prefs.zone))} · {formatTime(entry.at, prefs)} · Policy v{entry.version}</small></span><b>{number(entry.before)} → {number(entry.after)}</b></div>)}
      </div></details>}
      {dayScore?.finalAt && scorePlan?.kind === 'committed' && correctionOptions.length > 0 && <details className="settings-details form-stack"><summary>Record a historical excusal</summary>
        <Field label="Commitment"><select value={correctionTask} onChange={(event) => setCorrectionTask(event.target.value)}><option value="">Choose a commitment</option>{correctionOptions.map((item) => <option key={item.taskId} value={item.taskId}>{item.title}</option>)}</select></Field>
        <Field label="Correction reason"><input maxLength={240} value={correctionReason} onChange={(event) => setCorrectionReason(event.target.value)} /></Field>
        <Button tone="secondary" disabled={!correctionTask || !correctionReason.trim()} onClick={() => void mutate((draft, when) =>
          excuseHistoricalCommitment(draft, debriefDay, correctionTask, correctionReason, when)).then((ok) => {
          if (ok) { setCorrectionTask(''); setCorrectionReason('') }
        })}>Record correction</Button>
      </details>}
      {([['wins', 'What went well?'], ['improve', 'What could have gone better?'], ['tomorrow', 'What is one adjustment for tomorrow?']] as const).map(([key, label]) =>
        <Field key={key} label={label}><textarea rows={2} maxLength={4000} value={reflection[key]} onChange={(event) => setReflection({ ...reflection, [key]: event.target.value })} /></Field>)}
      <div className="button-row end">{prefs.ai.provider === 'ollama' && <Button tone="secondary" disabled={coaching} onClick={async () => {
        setCoaching(true)
        const text = await withFallback(() => optionalCoach(prefs).generateDailyDebrief(summary), summary)
        setReflection((value) => ({ ...value, summary: text })); setCoaching(false)
      }}>Generate summary <ChevronRight size={14} /></Button>}<Button type="submit">Save debrief</Button></div>
    </form></Modal>}
  </>
}

function RecoveryBars({ counts, total }: { counts: ReturnType<typeof recoveryProgress>; total: number }) {
  return <div className="category-bars analytics-recovery">
    {([['Completed by deadline', counts.onTime], ['Completed after deadline', counts.late],
      ['Past due and still open', counts.pastDue], ['Open with time remaining', counts.upcoming]] as const).map(([label, count]) =>
      <div key={label}><span>{label}<b>{count} / {total}</b></span>
        <progress aria-label={label} value={count} max={total} />
      </div>)}
  </div>
}

function DeadlinePatterns({ pattern, recurring }: {
  pattern: ReturnType<typeof windows>
  recurring: ReturnType<typeof recurringDeadlines>
}) {
  return <div className="analytics-patterns">
    <h3>On-time completion by time window</h3>
    {pattern ? <p>More often on time from {clockHour(pattern.best.hour)}–{clockHour(pattern.best.hour + 3)}
      {' '}({pattern.best.adhered}/{pattern.best.due}) than from {clockHour(pattern.worst.hour)}–{clockHour(pattern.worst.hour + 3)}
      {' '}({pattern.worst.adhered}/{pattern.worst.due}). Compare the commitments you scheduled in those windows.</p>
      : <p className="muted">No distinct time windows to compare. A comparison needs at least seven days with known deadlines and five commitments in each of two time windows.</p>}
    <h3>Recurring commitments with missed deadlines</h3>
    {recurring.length ? <ul>{recurring.map((entry) => <li key={entry.seriesId}>{entry.title} · {entry.days} days</li>)}</ul>
      : <p className="muted">No recurring series with a known missed deadline on two or more days in this range.</p>}
  </div>
}

function PeriodReview({ days, close }: { days: 7 | 30; close: () => void }) {
  const { data, now } = useWorkspace()
  const prefs = data.preferences!
  const today = localDay(now, prefs.zone)
  const from = addDays(today, -days)
  const through = addDays(today, -1)
  const previousFrom = addDays(from, -days)
  const previousThrough = addDays(from, -1)
  const current = summarize(data, from, through)
  const prior = summarize(data, previousFrom, previousThrough)
  const counts = accountability(data, from, through, now)
  const recovery = recoveryProgress(current.recovery, now)
  const { cells, observedDays } = heatmap(data, from, through)
  const pattern = windows(cells, observedDays)
  const recurring = recurringDeadlines(data, from, through)
  const [coaching, setCoaching] = useState(false)
  const [coachText, setCoachText] = useState('')
  const change = current.average !== null && prior.average !== null && current.scores.length >= 3 && prior.scores.length >= 3
    ? Math.round(current.average - prior.average) : null
  const wellnessDays = new Set(data.wellness.map((entry) => localDay(instant(entry.at), prefs.zone))
    .filter((day) => day >= from && day <= through))
  const obstacles = new Map<string, Set<string>>()
  for (const entry of current.obstacles) {
    const label = entry.answers.detail.trim().toLowerCase()
    if (!label) continue
    const dates = obstacles.get(label) ?? new Set<string>()
    dates.add(localDay(instant(entry.at), prefs.zone))
    obstacles.set(label, dates)
  }
  const repeated = [...obstacles].filter(([, dates]) => dates.size >= 2).sort((a, b) => b[1].size - a[1].size)[0]
  const summary = current.average === null ? 'No finalized ratings in this period.'
    : 'Average finalized score ' + scoreValue(current.average) + ' across ' + current.scores.length + ' rated days.'

  return <Modal title={days === 7 ? 'Weekly review' : 'Monthly review'} close={close}>
    <div className="dialog-body form-stack analytics-report">
      <p>Last {days} complete days · {formatDay(from)} – {formatDay(through)}</p>
      <p>{summary} {change === null
        ? 'A score comparison needs at least three rated days in each period (' + current.scores.length + ' this period, ' + prior.scores.length + ' prior).'
        : (change > 0 ? '+' : '') + change + ' pts vs the preceding ' + days + ' days (' + prior.scores.length + ' rated days).'}</p>
      <div className="metric-grid">
        <div><b>{percentage(counts.completed, counts.committed)}</b><small>Locked commitments completed · {counts.completed}/{counts.committed}</small></div>
        <div><b>{percentage(counts.answered, counts.checks)}</b><small>Required check-ins answered · {counts.answered}/{counts.checks}</small></div>
        <div><b>{current.sessions.length ? current.minutes + ' min' : '—'}</b><small>Focus recorded · {current.sessions.length} finished sessions</small></div>
      </div>
      <h3>Recovery follow-through</h3>
      {current.recovery.length ? <RecoveryBars counts={recovery} total={current.recovery.length} /> : <p className="muted">No recovery actions scheduled to start in this period.</p>}
      <DeadlinePatterns pattern={pattern} recurring={recurring} />
      {repeated && <p>Repeated check-in report on {repeated[1].size} different days: “{repeated[0]}”</p>}
      <div className="analytics-patterns">
        <h3>Related records</h3>
        <p>Wellness entries on {wellnessDays.size} of {days} days. <Link to="/wellness" onClick={close}>View wellness trends</Link></p>
        <p><Link to="/intentions?tab=analytics" onClick={close}>View reported Intention outcomes</Link></p>
      </div>
      {days === 7 && prefs.ai.provider === 'ollama' && <Button tone="secondary" disabled={coaching} onClick={async () => {
        setCoaching(true)
        setCoachText(await withFallback(() => optionalCoach(prefs).generateWeeklyReview(summary), summary))
        setCoaching(false)
      }}>{coaching ? 'Generating…' : 'Generate coach review'}</Button>}
      {coachText && <p role="status">{coachText}</p>}
    </div>
  </Modal>
}
