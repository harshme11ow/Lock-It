import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Activity, BarChart3, CalendarRange, ChevronRight, Flame, ListChecks, Plus, Timer } from 'lucide-react'
import { useWorkspace } from '../app/workspace'
import { Button, Empty, Field, Heading, Modal, PanelTitle, number } from '../components/ui'
import { addDays, formatDay, formatTime, localDay } from '../domain/calendar'
import { heatmap, lastWeek, summarize, windows } from '../domain/analytics'
import { instant } from '../domain/model'
import { excuseHistoricalCommitment } from '../domain/scoring'
import { saveTask } from '../domain/tasks'
import { optionalCoach, withFallback } from '../services/ai'
import { ScoreChart } from './Overview'

const ranges = { Today: 1, 'Last 7 days': 7, 'Last 30 days': 30, 'Last 90 days': 90, Year: 365, 'All time': 0, Custom: 0 } as const
const dow = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const percentage = (done: number, total: number) => total ? Math.round(done * 100 / total) + '%' : '—'

export default function Analytics() {
  const { data, now, mutate } = useWorkspace()
  const prefs = data.preferences!
  const today = localDay(now, prefs.zone)
  const [range, setRange] = useState<keyof typeof ranges>('Last 7 days')
  const [from, setFrom] = useState(addDays(today, -6))
  const [to, setTo] = useState(today)
  const [rolling, setRolling] = useState(false)
  const [heat, setHeat] = useState<'completed' | 'adhered' | 'focus' | 'missed'>('completed')
  const [debrief, setDebrief] = useState(false)
  const [debriefDay, setDebriefDay] = useState(addDays(today, -1))
  const [reflection, setReflection] = useState(() => data.debriefs.find((item) => item.day === addDays(today, -1))
    ?? { day: addDays(today, -1), wins: '', improve: '', tomorrow: '', summary: '' })
  const [weekly, setWeekly] = useState(false)
  const [coaching, setCoaching] = useState(false)
  const [weeklyText, setWeeklyText] = useState('')
  const [correctionTask, setCorrectionTask] = useState('')
  const [correctionReason, setCorrectionReason] = useState('')
  const [carrying, setCarrying] = useState<string | null>(null)
  const start = range === 'Custom' ? from : ranges[range] ? addDays(today, 1 - ranges[range]) : '0001-01-01'
  const end = range === 'Custom' ? to : today
  const metrics = summarize(data, start, end)
  const cells = heatmap(data, start, end)
  const pattern = windows(cells, metrics.scores.length)
  const [weekStart, weekEnd] = lastWeek(today)
  const currentWeek = summarize(data, weekStart, weekEnd)
  const previousWeek = summarize(data, addDays(weekStart, -7), addDays(weekEnd, -7))
  const categories = [...new Set(metrics.tasks.map((entry) => entry.category))].map((category) => {
    const tasks = metrics.tasks.filter((entry) => entry.category === category)
    return { category, total: tasks.length, complete: tasks.filter((item) => item.completedAt).length }
  })
  const change = currentWeek.average !== null && previousWeek.average !== null ? currentWeek.average - previousWeek.average : null
  const intraday = data.scoreEvents.filter((entry) => entry.day === (range === 'Today' ? today : end) && entry.after !== null)
  const daily = metrics.scores.map((entry, index) => {
    const sample = metrics.scores.slice(Math.max(0, index - 6), index + 1)
    return { at: formatDay(entry.day), value: rolling ? sample.reduce((sum, item) => sum + (item.value ?? 0), 0) / sample.length : entry.value }
  })
  const dailyStats = summarize(data, debriefDay, debriefDay)
  const dayScore = data.scores.find((entry) => entry.day === debriefDay)
  const scorePlan = data.plans.find((entry) => entry.day === debriefDay)
  const dayLedger = data.scoreEvents.filter((entry) => entry.day === debriefDay)
  const correctionOptions = scorePlan?.commitments.filter((item) => !data.scoreCorrections.some((entry) => entry.day === debriefDay && entry.taskId === item.taskId)) ?? []
  const outstanding = dailyStats.tasks.filter((entry) => !entry.completedAt)
  const summary = dailyStats.scores.length ? 'Final score ' + number(dayScore?.value) + '%. '
    + dayScore?.completed + ' commitments completed, ' + dayScore?.missed + ' missed. ' + dailyStats.minutes + ' minutes of focus.' : 'No finalized score for this day.'
  const repeatObstacles = currentWeek.obstacles.reduce<Record<string, number>>((counts, entry) => {
    const key = entry.answers.detail.trim().toLowerCase()
    counts[key] = (counts[key] ?? 0) + 1
    return counts
  }, Object.create(null) as Record<string, number>)
  const repeated = Object.entries(repeatObstacles).filter(([, count]) => count > 1).sort((a, b) => b[1] - a[1])
  const weekSummary = currentWeek.scores.length
    ? 'Weekly average ' + number(currentWeek.average) + '% across ' + currentWeek.scores.length + ' finalized days. Recovery follow-through: ' + percentage(currentWeek.recovered, currentWeek.recovery.length) + '.'
    : 'Record more finalized days to see a weekly score summary.'
  const weekPattern = windows(heatmap(data, weekStart, weekEnd), currentWeek.scores.length)

  return <>
    <Heading title="Analytics" description="Review commitments, consistency, and the time you put in."><Link className="button button-quiet" to="/intentions?tab=analytics">Intention analytics</Link><Button tone="secondary" onClick={() => setWeekly(true)}><CalendarRange size={17} /> Weekly review</Button><Button onClick={() => setDebrief(true)}><Plus size={17} /> Daily debrief</Button></Heading>
    <div className="analytics-toolbar"><div className="segment" aria-label="Analytics date range">{Object.keys(ranges).map((key) => <button key={key} aria-pressed={key === range} onClick={() => setRange(key as keyof typeof ranges)}>{key}</button>)}</div>
      {range === 'Custom' && <div className="inline-form"><input aria-label="Start date" type="date" value={from} max={to} onChange={(event) => { if (event.target.value) setFrom(event.target.value) }} /><input aria-label="End date" type="date" min={from} value={to} onChange={(event) => { if (event.target.value) setTo(event.target.value) }} /></div>}</div>
    <section className="stat-strip analytics-stats">
      {[['Average finalized score', metrics.average === null ? '—' : number(metrics.average) + '%'],
        ['Task completion', percentage(metrics.completed.length, metrics.tasks.length)], ['Check-in compliance', percentage(metrics.answered, metrics.checks.length)],
        ['Focus recorded', metrics.minutes + 'm'], ['Recovery follow-through', percentage(metrics.recovered, metrics.recovery.length)]].map(([label, value]) =>
        <div key={label} className="panel stat-card"><div><span>{label}</span><strong>{value}</strong></div></div>)}
    </section>
    <div className="content-grid">
      <section className="panel padded-panel"><PanelTitle title={range === 'Today' ? 'Intraday score' : 'Finalized scores'} icon={<Activity size={17} />}>
        {range !== 'Today' && <label className="checkbox-row"><input type="checkbox" checked={rolling} onChange={(event) => setRolling(event.target.checked)} /> Rolling average</label>}</PanelTitle>
        <p className="panel-description">{range === 'Today' ? intraday.length + ' score events recorded' : metrics.scores.length + ' rated days · ' + (range === 'All time' ? 'All time' : formatDay(start) + ' – ' + formatDay(end))}</p>
        {range === 'Today' ? intraday.length ? <ScoreChart points={intraday.map((entry) => ({ at: instant(entry.at), value: entry.after }))} gradientId="intraday" prefs={prefs} /> : <Empty title="No score changes today" />
          : daily.length ? <ScoreChart points={daily} gradientId="daily" /> : <Empty title="No finalized scores in this range" icon={<BarChart3 size={21} />} />}
      </section>
      <section className="panel padded-panel"><PanelTitle title="Completion by category" icon={<ListChecks size={17} />} />
        {categories.length ? <div className="category-bars">{categories.map((item) => <div key={item.category}><span>{item.category}<b>{item.complete} / {item.total}</b></span><progress max={item.total} value={item.complete} /></div>)}</div> : <Empty title="No categorized tasks" />}
        <div className="metric-grid"><div><Timer size={17} /><b>{metrics.planned}m</b><small>Estimated task time</small></div><div><Flame size={17} /><b>{metrics.minutes}m</b><small>Recorded focus time</small></div></div>
      </section>
    </div>
    <section className="panel padded-panel analytics-heat">
      <PanelTitle title="Weekly activity heatmap" icon={<CalendarRange size={17} />}>
        <select className="compact-input" aria-label="Heatmap metric" value={heat} onChange={(event) => setHeat(event.target.value as typeof heat)}>
          <option value="completed">Completion events</option><option value="adhered">On-time commitments</option><option value="focus">Focus minutes by start hour</option><option value="missed">Missed deadlines</option>
        </select></PanelTitle>
      <div className="heat-scroll"><table className="heatmap"><thead><tr><th scope="col">Day</th>{cells[0].map((_, hour) => <th key={hour} scope="col">{hour % 3 === 0 ? String(hour).padStart(2, '0') : <span className="sr-only">{hour}</span>}</th>)}</tr></thead>
        <tbody>{cells.map((row, day) => <tr key={dow[day]}><th scope="row">{dow[day]}</th>{row.map((cell, hour) => <td key={hour} data-intensity={cell[heat] ? Math.min(4, Math.ceil(cell[heat] / (heat === 'focus' ? 15 : 1))) : 0} title={dow[day] + ' ' + hour + ':00 · ' + cell[heat]}><span className="sr-only">{cell[heat]}</span></td>)}</tr>)}</tbody>
      </table></div>
      <p className="muted">{pattern ? 'Highest on-time adherence at ' + pattern.best.hour + ':00–' + (pattern.best.hour + 3) + ':00 (' + pattern.best.due + ' due). Lowest at '
        + pattern.worst.hour + ':00–' + (pattern.worst.hour + 3) + ':00 (' + pattern.worst.due + ' due).' : 'Productive time windows need at least seven scored days and five due commitments in each compared time window.'}</p>
    </section>
    {weekly && <Modal title="Weekly review" close={() => setWeekly(false)}><div className="dialog-body form-stack">
      <p>{formatDay(weekStart)} – {formatDay(weekEnd)} · {currentWeek.scores.length} finalized scored days</p><p>{weeklyText || weekSummary}</p>
      <div className="metric-grid"><div><b>{percentage(currentWeek.completed.length, currentWeek.tasks.length)}</b><small>Completion rate</small></div><div><b>{change === null ? '—' : (change >= 0 ? '+' : '') + number(change)}</b><small>Points vs previous week</small></div><div><b>{currentWeek.minutes}m</b><small>Focus recorded</small></div><div><b>{currentWeek.scores.filter((item) => (item.value ?? 0) >= 80).length}/{currentWeek.scores.length}</b><small>Rated days at 80% or above</small></div></div>
      {weekPattern && <p>Try scheduling demanding work from {weekPattern.best.hour}:00 to {weekPattern.best.hour + 3}:00, the week’s strongest window across {weekPattern.best.due} commitments.</p>}
      {repeated.length > 0 && <p>Recurring obstacle: “{repeated[0][0]}” ({repeated[0][1]} reports). Pick a step to reduce it before the next session.</p>}
      {prefs.ai.provider === 'ollama' && <Button tone="secondary" disabled={coaching} onClick={async () => {
        setCoaching(true)
        setWeeklyText(await withFallback(() => optionalCoach(prefs).generateWeeklyReview(weekSummary), weekSummary))
        setCoaching(false)
      }}>{coaching ? 'Generating…' : 'Generate coach review'}</Button>}
    </div></Modal>}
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
      {intraday.at(-1) && range === 'Today' && <p className="muted">Last score change at {formatTime(intraday.at(-1)!.at, prefs)}</p>}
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
