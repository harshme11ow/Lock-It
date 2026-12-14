import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Activity, ArrowDownRight, ArrowRight, CalendarRange, Check, ChevronRight, Circle, CircleCheck, Clock3, Flame, History, ListChecks, LockKeyhole, MessageSquareCheck, MoonStar, Plus, Sparkles, Target, Timer } from 'lucide-react'
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useWorkspace } from '../app/workspace'
import { Button, Empty, Field, Modal, PanelTitle, number } from '../components/ui'
import { addDays, atLocal, formatDay, formatTime, localDay, localTime } from '../domain/calendar'
import { instant, iso, type Preferences } from '../domain/model'
import { accountability } from '../domain/analytics'
import { taskDisplayStatus, planDay, updateTask } from '../domain/tasks'
import { deferCheck, openCheck } from '../domain/checkins'
import { checkInPath } from '../domain/notifications'
import { nextActionableCheck } from '../domain/scheduling'
import { TaskEditor } from './Tasks'
import { useOnline } from '../services/social'
import './analytics.css'

export function ScoreChart({ points, gradientId = 'overview', prefs }: { points: { at: number; value: number | null }[]; gradientId?: string; prefs?: Preferences }) {
  if (!points.length) return null
  const start = points[0].at
  const end = points.at(-1)?.at ?? start
  const ticks: number[] = []
  if (prefs) {
    const step = end - start > 8 * 3_600_000 ? 2 * 3_600_000 : 3_600_000
    const rounded = Math.floor(start / 60_000) * 60_000 - Number(localTime(start, prefs.zone).slice(3)) * 60_000
    for (let tick = rounded < start ? rounded + step : rounded; tick <= end; tick += step) ticks.push(tick)
  }
  const label = (at: number) => prefs ? formatTime(at, prefs) : formatDay(iso(at).slice(0, 10))
  return <div className="chart-container" aria-hidden="true">
    <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={150}>
      <AreaChart data={points} accessibilityLayer={false} margin={{ top: 9, right: 18, left: -14, bottom: 0 }}>
        <defs><linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#678eff" stopOpacity={0.28} /><stop offset="100%" stopColor="#678eff" stopOpacity={0.015} /></linearGradient></defs>
        <CartesianGrid stroke="#273449" strokeDasharray="3 5" vertical={false} />
        <XAxis dataKey="at" type="number" domain={start === end ? [start - 1, end + 1] : ['dataMin', 'dataMax']} minTickGap={20}
          ticks={start === end ? [start] : prefs ? ticks.length >= 2 ? ticks : [start, end] : undefined}
          tickFormatter={label}
          tick={{ fill: '#8292aa', fontSize: 11 }} tickLine={false} axisLine={false} tickMargin={10} />
        <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickFormatter={(value) => value + '%'} tickLine={false} axisLine={false} tick={{ fill: '#8292aa', fontSize: 11 }} />
        <Tooltip labelFormatter={(value) => label(Number(value))}
          formatter={(value) => [number(Number(value)) + '%', 'Score']}
          contentStyle={{ backgroundColor: '#111c31', borderColor: '#2b3a56', borderRadius: 8, fontSize: 12 }} labelStyle={{ color: '#a4b0c3' }} />
        <Area type={prefs ? 'stepAfter' : 'linear'} dataKey="value" stroke="#7297ff" strokeWidth={2.4} fill={'url(#' + gradientId + ')'}
          dot={!prefs || start === end ? { r: points.length > 35 ? 1.5 : 3, fill: '#93adff' } : false}
          activeDot={{ r: 5, strokeWidth: 2, stroke: '#0e1727', fill: '#93adff' }} isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
  </div>
}

export default function Overview() {
  const { data, mode, now, mutate } = useWorkspace()
  const prefs = data.preferences!
  const day = localDay(now, prefs.zone)
  const navigate = useNavigate()
  const { snapshot, phase } = useOnline()
  const [task, setTask] = useState(false)
  const [plan, setPlan] = useState(false)
  const [ledger, setLedger] = useState(false)
  const [showActivity, setShowActivity] = useState(false)
  const [rest, setRest] = useState(false)
  const [restReason, setRestReason] = useState('')
  const tasks = data.tasks.filter((entry) => entry.day === day && !entry.deletedAt).sort((a, b) => a.order - b.order)
  const score = data.scores.find((entry) => entry.day === day)
  const dailyPlan = data.plans.find((entry) => entry.day === day)
  const checks = data.checks.filter((entry) => entry.day === day && entry.status !== 'dismissed')
  const next = nextActionableCheck(data.checks, now)
  const nextTask = data.tasks.find((entry) => entry.id === next?.taskId)
  const upcomingCommitment = tasks.filter((entry) => entry.scored && entry.due &&
    ['Planned', 'In progress'].includes(entry.status)).map((entry) => ({
      entry, due: dailyPlan?.commitments.find((item) => item.taskId === entry.id)?.dueAt ?? new Date(atLocal(day, entry.due!, prefs.zone)).toISOString(),
    })).filter(({ due }) => instant(due) >= now).sort((a, b) => instant(a.due) - instant(b.due))[0]
  const overdue = tasks.filter((item) => taskDisplayStatus(item, data, now) === 'Overdue')
  const history = data.scoreEvents.filter((entry) => entry.day === day).sort((a, b) => instant(a.at) - instant(b.at))
  const activity = [
    ...history.map((entry) => ({ id: entry.id, at: entry.at, label: entry.cause, kind: 'Score', change: number(entry.before) + ' → ' + number(entry.after) })),
    ...data.taskEvents.filter((entry) => entry.kind === 'completed' && localDay(instant(entry.at), prefs.zone) === day)
      .map((entry) => ({ id: entry.id, at: entry.at, label: entry.after.title, kind: 'Task completed', change: '' })),
    ...data.responses.filter((entry) => localDay(instant(entry.at), prefs.zone) === day)
      .map((entry) => ({ id: entry.id, at: entry.at, label: data.tasks.find((task) => task.id === checks.find((check) => check.id === entry.checkId)?.taskId)?.title ?? 'Progress update', kind: 'Check-in', change: '' })),
  ].sort((a, b) => instant(b.at) - instant(a.at))
  const weekly = data.scores.filter((entry) => entry.finalAt && entry.value !== null && entry.day >= addDays(day, -7) && entry.day < day)
  const mean = weekly.length ? weekly.reduce((sum, entry) => sum + (entry.value ?? 0), 0) / weekly.length : null
  let streak = 0
  for (let date = addDays(day, -1); ; date = addDays(date, -1)) {
    const entry = data.scores.find((item) => item.day === date && item.finalAt)
    if (entry?.kind === 'rest') continue
    if (entry?.value !== null && (entry?.value ?? 0) >= 80) streak += 1
    else break
  }
  const focus = Math.floor(data.sessions.filter((entry) => entry.endedAt && localDay(instant(entry.startedAt), prefs.zone) === day)
    .reduce((sum, entry) => sum + entry.elapsed, 0) / 60_000)
  const counts = accountability(data, day, day, now)
  const completed = tasks.filter((entry) => entry.status === 'Completed').length
  const value = score?.value ?? null
  const change = value !== null ? Math.round(value - (history.find((entry) => entry.after !== null)?.after ?? value)) : null
  const points = history.filter((entry) => entry.after !== null).map((entry) => ({ at: instant(entry.at), value: entry.after }))
  if (value !== null) points.push({ at: now, value })
  const timer = next ? Math.max(0, Math.ceil((instant(next.at) - now) / 60_000)) : null
  const timerText = timer === null ? '—' : next?.recoveredAt ? 'Ready to review' : timer === 0 ? 'Ready now' : timer < 2 ? '< 2m'
    : [timer >= 60 ? Math.floor(timer / 60) + 'h' : '', timer % 60 ? timer % 60 + 'm' : ''].filter(Boolean).join(' ')
  const yesterday = data.tasks.filter((entry) => entry.day === addDays(day, -1) && !entry.deletedAt
    && ['Planned', 'In progress'].includes(entry.status))

  async function checkNow(taskId: string | null = nextTask?.id ?? null) {
    if (next && taskId === (nextTask?.id ?? null)) navigate(checkInPath(next.id))
    else {
      let id = ''
      if (await mutate((draft, when) => { id = openCheck(draft, when, taskId) })) navigate(checkInPath(id))
    }
  }

  return <>
    <div className="overview-heading">
      <div><div className="plan-eyebrow"><span /> {dailyPlan?.kind === 'rest' ? 'REST DAY' : dailyPlan ? 'DAILY PLAN LOCKED' : 'DAILY PLAN OPEN'}</div><h1>Overview</h1><p>Stay on track with the commitments you made to yourself.</p></div>
      <div className="heading-actions">
        <Button tone="secondary" onClick={() => setPlan(true)}><CalendarRange size={17} /> {dailyPlan ? 'View daily plan' : 'Plan my day'}</Button>
        <Button onClick={() => setTask(true)}><Plus size={18} /> New task</Button>
      </div>
    </div>
    <div className="dashboard-top">
      <section className="panel score-card">
        <PanelTitle icon={<Target size={17} />} title="Daily score"><span className={'pill ' + (value === null ? 'pill-muted' : 'pill-blue')}>{dailyPlan?.kind === 'rest' ? 'Rest day' : value === null ? 'Unrated' : score?.finalAt ? 'Finalized' : 'Provisional'}</span></PanelTitle>
        <div className="score-body">
          <div className="score-gauge" aria-label={value === null ? 'No score' : Math.round(value) + '% daily score'}>
            <svg viewBox="0 0 120 120" aria-hidden="true"><circle className="ring-track" cx="60" cy="60" r="51" /><circle className="ring-value" cx="60" cy="60" r="51" pathLength="100" strokeDasharray={(value ?? 0) + ' 100'} /></svg>
            <div><strong>{number(value)}</strong>{value !== null && <span>%</span>}</div>
          </div>
          <div className="score-details">
            {change !== null && <div className="score-change">{change < 0 ? <ArrowDownRight size={16} /> : <Activity size={15} />}{(change > 0 ? '+' : '') + change + ' pts today'}</div>}
            {value !== null && <strong>{score?.completed} <span>/ {score?.committed}</span></strong>}
            <small>{value !== null ? 'Locked commitments complete' : !dailyPlan ? 'Lock a plan to start scoring' : dailyPlan.kind === 'rest' ? 'No score on rest days' : 'No scored commitments'}</small>
          </div>
        </div>
        <button className="text-action card-footer" onClick={() => setLedger(true)}>Score breakdown <ChevronRight size={15} /></button>
      </section>
      <section className="panel check-card">
        <PanelTitle icon={<Timer size={17} />} title="Next check-in">{next && <span className="pill pill-muted"><span className="mini-dot" /> {formatTime(next.at, prefs)}</span>}</PanelTitle>
        <div className="check-body"><strong>{timerText}</strong><span>{nextTask?.title || (next ? 'Daily progress check-in' : 'No check-in scheduled')}</span>
          <p>{next ? 'Reflect on your progress and choose your next step.' : 'Start a progress check-in whenever you need one.'}</p>
        </div>
        <div className="card-footer card-buttons"><Button tone="primary" onClick={() => void checkNow()}><MessageSquareCheck size={15} /> Check in now</Button>
          {next?.status === 'pending' && !next.recoveredAt && <Button tone="secondary" onClick={() => void mutate((draft, time) => deferCheck(draft, next.id, time))}><Clock3 size={15} /> Snooze</Button>}</div>
      </section>
      <section className="panel coach-card">
        <PanelTitle icon={<Sparkles size={17} />} title="Coach insight"><span className="pill pill-purple">{mode === 'demo' ? 'Built-in coach' : prefs.ai.provider === 'ollama' ? 'Ollama enabled' : 'Built-in coach'}</span></PanelTitle>
        <div className="coach-body">
          <div className="coach-label">{overdue.length ? 'RECOVERY SUGGESTION' : dailyPlan ? 'NEXT ACTION' : 'DAILY PLANNING'}</div>
          <h3>{overdue.length ? 'Make your next step smaller.' : dailyPlan ? 'Choose one commitment to move forward.' : 'Start with a realistic plan.'}</h3>
          <p>{overdue.length ? '“' + overdue[0].title + '” is overdue. Pick one step you can start today.' : dailyPlan ? 'Use a check-in to define a specific outcome and when you’ll work on it.' : 'Write down what you can finish today and lock the commitments that matter.'}</p>
        </div>
        {overdue.length ? <button className="text-action card-footer" onClick={() => void checkNow(overdue[0].id)}>Start recovery <ArrowRight size={15} /></button>
          : <button className="text-action card-footer" onClick={() => dailyPlan ? void checkNow() : setPlan(true)}>{dailyPlan ? 'Open check-in' : 'Open daily plan'} <ArrowRight size={15} /></button>}
      </section>
    </div>
    <div className="dashboard-middle">
      <section className="panel timeline-card">
        <PanelTitle icon={<Activity size={17} />} title="Productivity timeline"><span className="pill pill-muted">Today</span></PanelTitle>
        <p className="panel-description">Score changes throughout your day.</p>
        {points.length > 1 ? <ScoreChart points={points} prefs={prefs} /> : <Empty title="No score history yet" icon={<Activity size={20} />}>Lock a plan with scored commitments to begin tracking.</Empty>}
        <div className="timeline-footer"><span><i /> Daily score</span><div className="button-row"><button className="text-action" onClick={() => setShowActivity(true)}>Activity log</button><Link className="text-action" to="/analytics?range=today">Explore score events <ArrowRight size={14} /></Link></div></div>
      </section>
      <section className="panel commitments-card">
        <PanelTitle icon={<ListChecks size={17} />} title="Today’s commitments"><Link className="icon-button" aria-label="Open my tasks" to="/tasks"><ChevronRight size={18} /></Link></PanelTitle>
        {upcomingCommitment && <p className="panel-description upcoming-commitment">Next due at {formatTime(upcomingCommitment.due, prefs)} · <Link className="text-action" to={'/tasks?edit=' + upcomingCommitment.entry.id}>{upcomingCommitment.entry.title}</Link></p>}
        {tasks.length ? <div className="commitment-list">{tasks.slice(0, 5).map((entry) => {
          const status = taskDisplayStatus(entry, data, now)
          const checked = status === 'Completed'
          return <div className="commitment-row" key={entry.id}>
            <button className={'completion-icon ' + (checked ? 'is-completed' : status === 'Overdue' ? 'is-overdue' : status === 'In progress' ? 'is-current' : '')}
              aria-label={(checked ? 'Reopen ' : 'Complete ') + entry.title} onClick={() => void mutate((draft, when) => { updateTask(draft, entry.id, checked ? 'Planned' : 'Completed', when, checked ? '' : entry.completionNotes) })}>
              {checked ? <Check size={13} /> : status === 'In progress' ? <span /> : <Circle size={14} />}
            </button>
            <div className="commitment-text"><Link to={'/tasks?edit=' + entry.id}>{entry.title}</Link><small>{entry.category}{entry.due ? ' · ' + formatTime(atLocal(day, entry.due, prefs.zone), prefs) : ''}</small></div>
            <span className={'status-label state-' + status.replaceAll(' ', '-').toLowerCase()}>{status === 'Completed' ? 'Done' : status}</span>
          </div>
        })}</div> : <Empty title="No tasks planned" icon={<ListChecks size={20} />}>Add a task to build your plan.</Empty>}
        <Link to="/tasks" className="text-action card-footer">View all tasks <ArrowRight size={15} /></Link>
      </section>
    </div>
    <section className="stat-strip" aria-label="Performance statistics">
      {[
        { icon: CircleCheck, label: 'Tasks completed', value: String(completed), color: 'green' },
        { icon: CrossFocus, label: 'Focus time', value: focus + 'm', color: 'blue' },
        { icon: Activity, label: 'Weekly average', value: mean === null ? '—' : Math.round(mean) + '%', color: 'purple' },
        { icon: MessageSquareCheck, label: 'Required check-ins answered', value: counts.checks ? counts.answered + ' / ' + counts.checks : '—', color: 'cyan' },
        { icon: Flame, label: 'Consistency', value: streak + (streak === 1 ? ' day' : ' days'), color: 'amber' },
      ].map(({ icon: Icon, label, value: stat, color }) => <div className="panel stat-card" key={label}><span className={'stat-icon ' + color}><Icon size={17} /></span><div><span>{label}</span><strong>{stat}</strong></div></div>)}
    </section>
    <IntentOverview compact />
    {mode === 'personal' && snapshot?.friends.some((entry) => entry.state === 'accepted') && <section className="panel padded-panel friend-activity">
      <PanelTitle title="Friend activity" icon={<Activity size={17} />}><Link className="text-action" to="/friends">View friends <ArrowRight size={14} /></Link></PanelTitle>
      <div className="history-list">{snapshot.friends.filter((entry) => entry.state === 'accepted').slice(0, 5).map((entry) => <div key={entry.id}>
        <div className="avatar">{entry.name.slice(0, 1).toUpperCase()}</div><span><strong>{entry.name}</strong><small>{entry.updated_at ? (phase === 'connected' && now - instant(entry.updated_at) < 900_000 ? 'Updated ' : 'Last seen ') + formatTime(entry.updated_at, prefs) : 'Activity unavailable'}</small></span>
        {entry.done !== null && <span>{entry.done} / {entry.total} commitments</span>}{entry.score !== null && <b>{number(entry.score)}%</b>}
      </div>)}</div>
    </section>}
    {task && <TaskEditor day={day} close={() => setTask(false)} />}
    {ledger && <Modal title="Score breakdown" close={() => setLedger(false)}>
      <div className="dialog-body"><p>{formatDay(day, { dateStyle: 'full' })}</p>
        <div className="metric-grid"><div><b>{score?.committed ?? 0}</b><small>Committed</small></div><div><b>{score?.missed ?? 0}</b><small>Overdue incomplete</small></div><div><b>{score?.penalty ?? 0}</b><small>Check-in points deducted</small></div></div>
        <div className="history-list">{history.length ? [...history].reverse().map((item) => <div key={item.id}><History size={16} /><span><strong>{item.cause}</strong><small>{formatTime(item.at, prefs)} · Policy v{item.version}</small></span><b>{number(item.before)} → {number(item.after)}</b></div>) : <Empty title="No score changes recorded" />}</div>
      </div>
    </Modal>}
    {showActivity && <Modal title="Today’s activity" close={() => setShowActivity(false)}>
      <div className="dialog-body"><div className="history-list">{activity.length ? activity.map((item) => <div key={item.id}><Activity size={16} /><span><strong>{item.label}</strong><small>{formatTime(item.at, prefs)} · {item.kind}</small></span>{item.change && <b>{item.change}</b>}</div>) : <Empty title="No activity recorded today" />}</div></div>
    </Modal>}
    {plan && <Modal title={dailyPlan ? 'Your daily plan' : 'Morning briefing'} close={() => { setPlan(false); setRest(false) }}>
      <div className="dialog-body">
        <p>{formatDay(day, { dateStyle: 'full' })} · {tasks.reduce((sum, item) => sum + item.estimate, 0)} planned minutes · {checks.length} check-ins</p>
        {dailyPlan?.kind === 'rest' && <p className="callout">Rest day{dailyPlan.reason ? ' · ' + dailyPlan.reason : ''}</p>}
        <div className="history-list">{(dailyPlan?.commitments ?? tasks.filter((item) => item.scored).map((item) => ({
          taskId: item.id, title: item.title, dueAt: item.due ? new Date(atLocal(day, item.due, prefs.zone)).toISOString() : null,
        }))).map((item) => <div key={item.taskId}><LockKeyhole size={16} /><span>{item.title}</span><b>{item.dueAt ? formatTime(item.dueAt, prefs) : 'End of day'}</b></div>)}</div>
        {!dailyPlan && <p>Locking saves today’s scored commitments and deadlines for the score ledger.</p>}
        <div className="briefing-links"><Link to={'/tasks?day=' + addDays(day, -1)}>Yesterday’s unfinished tasks ({yesterday.length}) <ArrowRight size={14} /></Link><Link to="/check-ins">Scheduled check-ins <ArrowRight size={14} /></Link><Link to="/goals">Shared goals due today ({mode === 'personal' ? snapshot?.goals.filter((goal) => goal.accepted && localDay(instant(goal.deadline), prefs.zone) === day).length ?? 0 : 0}) <ArrowRight size={14} /></Link></div>
        {rest && <Field label="Reason for taking a rest day (optional)"><input value={restReason} maxLength={300} onChange={(event) => setRestReason(event.target.value)} /></Field>}
        {dailyPlan?.kind !== 'rest' && !score?.finalAt && <div className="button-row end"><Button tone="secondary" onClick={() => {
          if (rest) void mutate((draft, when) => planDay(draft, day, when, 'rest', restReason)).then((ok) => { if (ok) setPlan(false) })
          else setRest(true)
        }}><MoonStar size={16} /> {rest ? 'Confirm rest day' : 'Rest day'}</Button>
          {!rest && !dailyPlan && <Button onClick={() => void mutate((draft, when) => planDay(draft, day, when, 'committed')).then((ok) => { if (ok) setPlan(false) })}><LockKeyhole size={16} /> Lock plan</Button>}</div>}
      </div>
    </Modal>}
  </>
}

function CrossFocus({ size }: { size?: number }) { return <Timer size={size} /> }
import { IntentOverview } from '../components/IntentOverview'
