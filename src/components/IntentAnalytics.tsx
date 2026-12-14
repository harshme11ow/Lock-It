import { useMemo, useState } from 'react'
import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useWorkspace } from '../app/workspace'
import { addDays, daysApart } from '../domain/calendar'
import { behavioralStats, fraction } from '../domain/reinforcementReview'
import type { Opportunity } from '../domain/reinforcementModel'
import { triggerLabels } from '../domain/reinforcement'
import { todayInWorkspace } from './IntentSchedule'
import { Empty, Field, PanelTitle } from './ui'
import '../pages/analytics.css'

type Rate = ReturnType<typeof fraction>
const percent = (rate: Rate) => rate.value === null ? 'N/A' : Math.round(rate.value) + '%'

function RateCard({ name, rate, description }: { name: string; rate: Rate; description: string }) {
  return <article><h3>{name}</h3><strong>{percent(rate)}</strong><small>{rate.count} of {rate.total} · {description}</small></article>
}

function rateWithSample(rate: Rate) {
  return rate.value === null ? 'No known outcomes' : percent(rate) + ' (' + rate.count + '/' + rate.total + ')'
}

export function IntentAnalytics() {
  const { data, now } = useWorkspace()
  const today = todayInWorkspace(data, now)
  const [range, setRange] = useState('7')
  const [start, setStart] = useState(addDays(today, -6))
  const [through, setThrough] = useState(today)
  const first = range === 'custom' ? start : range === 'year' ? `${today.slice(0, 4)}-01-01` : addDays(today, 1 - Number(range))
  const last = range === 'custom' ? through : today
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(first) && /^\d{4}-\d{2}-\d{2}$/.test(last) && first <= last
  const analytics = useMemo(() => {
    if (!valid) return null
    const summary = behavioralStats(data, first, last)
    const length = daysApart(first, last) + 1
    const size = Math.ceil(length / 35)
    const trend = Array.from({ length: Math.ceil(length / size) }, (_, index) => {
      const day = addDays(first, index * size)
      const end = addDays(first, Math.min(length - 1, (index + 1) * size - 1))
      const row = behavioralStats(data, day, end)
      const mean = (field: 'anticipated' | 'experienced') => {
        const values = row.attempts.flatMap((attempt) => attempt[field] === null ? [] : [attempt[field]])
        return values.length ? values.reduce((sum, item) => sum + item, 0) / values.length : null
      }
      return { day, end, Awareness: row.awareness.value, Execution: row.execution.value, Adherence: row.adherence.value,
        awarenessSample: row.awareness, executionSample: row.execution, adherenceSample: row.adherence,
        'Initiation minutes': row.initiation, 'Anticipated effort': mean('anticipated'), 'Experienced effort': mean('experienced') }
    })
    const previous = range === '7' || range === '30'
      ? behavioralStats(data, addDays(first, -length), addDays(first, -1)) : null
    return { summary, trend, previous }
  }, [data, first, last, range, valid])
  const stats = analytics?.summary
  const methodLabel = (source: Opportunity['source']) => source === 'behavior' ? 'Behavioral cue' : source === 'review' ? 'Review' : triggerLabels[source]
  return <div className="intent-form"><section className="panel intent-panel">
    <PanelTitle title="Behavioral analytics" />
    <div className="intent-form-grid"><Field label="Date range"><select value={range} onChange={(e) => setRange(e.target.value)}><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option><option value="year">Year to date</option><option value="custom">Custom dates</option></select></Field>
      {range === 'custom' && <><Field label="From"><input type="date" max={last || undefined} value={start} onChange={(e) => setStart(e.target.value)} /></Field><Field label="Through"><input type="date" min={first || undefined} value={through} onChange={(e) => setThrough(e.target.value)} /></Field></>}
    </div>
    {!stats ? <Empty title="Choose a valid date range" /> : <>
      <div className="intent-metrics"><RateCard name="Awareness" rate={stats.awareness} description="timely, among known awareness" />
        <RateCard name="Execution" rate={stats.execution} description="completed after timely awareness, among known outcomes" />
        <RateCard name="Adherence" rate={stats.adherence} description="completed, among all known outcomes" />
        <RateCard name="Reporting coverage" rate={stats.coverage} description="eligible opportunities with either answer known" /></div>
      <p className="muted">Rates use known answers. Intention outcomes, daily accountability, and recovery follow-through measure different records.</p>
      {analytics?.previous && <section className="analytics-section">
        <h3>{range === '7' ? 'Weekly' : 'Monthly'} comparison</h3>
        <p className="muted">The current range includes today. A change needs at least five known answers for that metric in both periods.</p>
        <div className="analytics-data"><table>
          <caption>Reported Intention outcomes compared with the preceding {range} days</caption>
          <thead><tr><th scope="col">Outcome</th><th scope="col">Current</th><th scope="col">Previous</th><th scope="col">Change</th></tr></thead>
          <tbody>{([['Awareness', 'awareness'], ['Execution', 'execution'], ['Adherence', 'adherence']] as const).map(([label, key]) => {
            const current = stats[key]
            const previous = analytics.previous![key]
            const change = current.value !== null && previous.value !== null && current.total >= 5 && previous.total >= 5
              ? Math.round(current.value - previous.value) : null
            return <tr key={key}><th scope="row">{label}</th><td>{rateWithSample(current)}</td><td>{rateWithSample(previous)}</td>
              <td>{change === null ? 'Insufficient data' : (change > 0 ? '+' : '') + change + ' pts'}</td></tr>
          })}</tbody>
        </table></div>
      </section>}
      {stats.coverage.count === 0 && <Empty title="No reported intention outcomes in this range"><p>Use an intention check-in to add an observation.</p></Empty>}
      {analytics && (stats.coverage.count > 0 || stats.attempts.length > 0) && <>
        {stats.coverage.count > 0 && <><div className="intent-chart" role="img" aria-label="Reported awareness, execution, and adherence. Exact counts are in the trend data table.">
          <ResponsiveContainer width="100%" height="100%"><LineChart accessibilityLayer={false} data={analytics.trend} margin={{ top: 12, left: 0, right: 24, bottom: 6 }}>
            <XAxis dataKey="day" tickFormatter={(day: string) => day.slice(5)} /><YAxis domain={[0, 100]} width={48} unit="%" />
            <Tooltip formatter={(value) => (typeof value === 'number' ? Math.round(value) + '%' : 'N/A')} />
            <Line type="monotone" name="Awareness" dataKey="Awareness" stroke="#78aaff" strokeWidth={2} isAnimationActive={false} />
            <Line type="monotone" name="Execution" dataKey="Execution" stroke="#80d6ac" strokeWidth={2} isAnimationActive={false} />
            <Line type="monotone" name="Adherence" dataKey="Adherence" stroke="#e5bc7f" strokeWidth={2} isAnimationActive={false} />
          </LineChart></ResponsiveContainer>
        </div>
        <div className="button-row intent-legend"><span>● Awareness</span><span>● Execution</span><span>● Adherence</span></div></>}
        {stats.delayCount > 0 && <Trend data={analytics.trend} title="Task initiation delay" lines={['Initiation minutes']} />}
        {analytics.trend.some((row) => row['Anticipated effort'] !== null || row['Experienced effort'] !== null) && <Trend data={analytics.trend} title="Self-reported discomfort" lines={['Anticipated effort', 'Experienced effort']} />}
        <details><summary>View trend data</summary><div className="analytics-data" role="region" tabIndex={0} aria-label="Scrollable Intention trend table"><table><caption>Reported outcomes and observations by period</caption><thead><tr><th scope="col">From</th><th scope="col">Through</th><th scope="col">Awareness</th><th scope="col">Execution</th><th scope="col">Adherence</th><th scope="col">Initiation (min)</th><th scope="col">Anticipated effort</th><th scope="col">Experienced effort</th></tr></thead><tbody>
          {analytics.trend.map((row) => <tr key={row.day}><th scope="row">{row.day}</th><td>{row.end}</td><td>{rateWithSample(row.awarenessSample)}</td><td>{rateWithSample(row.executionSample)}</td><td>{rateWithSample(row.adherenceSample)}</td><td>{row['Initiation minutes']?.toFixed(1) ?? 'N/A'}</td><td>{row['Anticipated effort']?.toFixed(1) ?? 'N/A'}</td><td>{row['Experienced effort']?.toFixed(1) ?? 'N/A'}</td></tr>)}
        </tbody></table></div></details>
      </>}
    </>}
  </section>
    {stats && <div className="intent-grid">
      <section className="panel intent-panel"><PanelTitle title="Reminders and follow-through" />
        <p>Local cue acknowledgements {percent(stats.acknowledgement)} · Dismissals {percent(stats.dismissal)} · Snoozed cues {stats.snooze} · Fatigue signals {stats.fatigue}</p>
        <p>Median initiation {stats.initiation == null ? 'N/A' : `${Math.round(stats.initiation)} min (${stats.delayCount} observations)`} · Median completed focus session {stats.focus == null ? 'N/A' : `${Math.round(stats.focus)} min`}</p>
        <div className="intent-table"><table><thead><tr><th>Cue type</th><th>Helpful</th><th>Rated</th></tr></thead><tbody>{[...new Set(stats.rows.map((item) => item.source))].map((source) => {
          const votes = stats.rows.filter((item) => item.source === source && item.cueHelpful !== null)
          return <tr key={source}><td>{methodLabel(source)}</td><td>{percent(fraction(votes.filter((item) => item.cueHelpful).length, votes.length))}</td><td>{votes.length}</td></tr>
        })}</tbody></table></div>
      </section>
      <section className="panel intent-panel"><PanelTitle title="Patterns to review" />
        {stats.awareness.total >= 5 && stats.execution.total >= 5 && (stats.awareness.value ?? 0) >= 70 && (stats.execution.value ?? 100) < 60 && <p>In this range, you commonly remembered in time and completed fewer of the actions you rated. Try making one first step smaller.</p>}
        {stats.fatigue >= 3 && <p>Several reports described unhelpful cues or getting used to reminders. Consider changing the timing or using a visible cue.</p>}
        {stats.coverage.count < 5 && <p className="muted">Fewer than five opportunities have reported outcomes. More observations can clarify a pattern.</p>}
        <h3>Reported obstacles</h3>{stats.reasons.length ? <ul>{stats.reasons.map(({ label, count }) => <li key={label}>{label} · {count}</li>)}</ul> : <p className="muted">No reasons reported.</p>}
        <h3>Intentions you forgot</h3>{stats.forgotten.length ? <ul>{stats.forgotten.map(({ label, count }) => <li key={label}>{label} · {count}</li>)}</ul> : <p className="muted">No forgotten intentions reported.</p>}
        <h3>By directive</h3><div className="intent-table"><table><thead><tr><th>Directive</th><th>Completed</th><th>Known outcomes</th></tr></thead><tbody>{data.reinforcement.directives.map((directive) => {
          const ids = new Set(data.reinforcement.intentions.filter((item) => item.directiveId === directive.id).map((item) => item.id))
          const known = stats.rows.filter((item) => item.intentionId && ids.has(item.intentionId) && item.execution !== 'unknown')
          return <tr key={directive.id}><td>{directive.title}</td><td>{percent(fraction(known.filter((item) => item.execution === 'completed').length, known.length))}</td><td>{known.length}</td></tr>
        })}</tbody></table></div>
      </section>
      <section className="panel intent-panel"><PanelTitle title="Training activity" />
        <p>{percent(stats.challenges)} completed or minimum action among {stats.challenges.total} reported attempts.</p>
        <p>Consecutive completed weeks meeting your adherence and recovery limits: {stats.sustainable.observed ? stats.sustainable.streak : 'N/A'}.</p>
        <div className="intent-heatmap" aria-label="Challenge completions by date">{Array.from({ length: Math.min(90, daysApart(first, last) + 1) }, (_, index) => {
          const day = addDays(last, index - Math.min(90, daysApart(first, last) + 1) + 1)
          const reported = stats.attempts.filter((item) => item.day === day && item.result !== 'pending')
          const successes = reported.filter((item) => item.result === 'completed' || item.result === 'minimum').length
          const text = `${day}: ${reported.length ? `${successes} of ${reported.length} completed` : 'no reports'}`
          return <span key={day} title={text} aria-label={text} data-level={reported.length ? successes ? 'complete' : 'recorded' : 'unknown'} />
        })}</div>
        <small className="muted">Most recent 90 days of the selected range. Green marks a completion or minimum action. Blue marks another reported result.</small>
      </section>
    </div>}
  </div>
}

function Trend({ data, title, lines }: { data: object[]; title: string; lines: string[] }) {
  return <div><h3>{title}</h3><div className="intent-chart" role="img" aria-label={title}>
    <ResponsiveContainer width="100%" height="100%"><LineChart accessibilityLayer={false} data={data} margin={{ top: 12, left: 0, right: 24, bottom: 6 }}>
      <XAxis dataKey="day" tickFormatter={(day: string) => day.slice(5)} /><YAxis domain={[0, lines.length === 1 ? 'auto' : 10]} width={46} /><Tooltip />
      {lines.map((line, index) => <Line key={line} name={line} dataKey={line} stroke={index ? '#80d6ac' : '#78aaff'} strokeWidth={2} isAnimationActive={false} />)}
    </LineChart></ResponsiveContainer>
  </div></div>
}
