import { useState, type FormEvent } from 'react'
import { useWorkspace } from '../app/workspace'
import { formatDay } from '../domain/calendar'
import { iso } from '../domain/model'
import { attemptSchema, categories, challengeSchema, levels, phases, trainingSchema, type Attempt, type Challenge, type Reinforcement } from '../domain/reinforcementModel'
import { assignChallenge, blankChallenge, changePhase, loadChallengeLibrary, progression } from '../domain/reinforcementReview'
import { Toggle } from './IntentEditors'
import { todayInWorkspace } from './IntentSchedule'
import { Button, Empty, ErrorText, Field, Modal, PanelTitle } from './ui'

const phaseFocus = [
  'Observe morning delay, low-stimulation tolerance, and situations you avoid.', 'Practice starting with small, repeatable actions.',
  'Pause before switching to an immediate distraction.', 'Extend one manageable effort by a small amount.',
  'Repeat sustainable actions in different contexts.', 'Keep the practices that support your normal routine.',
]

export function Training() {
  const { data, now, mutate } = useWorkspace()
  const state = data.reinforcement
  const day = todayInWorkspace(data, now)
  const [editing, setEditing] = useState<Challenge | null>(null)
  const [attempt, setAttempt] = useState<Attempt | null>(null)
  const [filter, setFilter] = useState('')
  const [message, setMessage] = useState('')
  const [options, setOptions] = useState(false)
  const progress = progression(state, day)
  const rest = data.plans.some((item) => item.day === day && item.kind === 'rest')
  const plan = state.training
  const available = state.challenges.filter((item) => !filter || item.category === filter)
  const inRecovery = Boolean(plan.recoveryUntil && day <= plan.recoveryUntil)

  async function assign(item: Challenge) {
    let assigned = false
    if (await mutate((work, when) => {
      const today = todayInWorkspace(work, when)
      if (!work.plans.some((row) => row.day === today && row.kind === 'rest')) assigned = assignChallenge(work.reinforcement, item.id, today, when)
    })) setMessage(assigned ? 'Challenge added to today.' : 'This challenge is unavailable today. Check frequency, selected categories, or recovery settings.')
  }
  return <div className="intent-form">
    <div className="intent-grid">
      <section className="panel intent-panel"><PanelTitle title="Training program"><Button tone="secondary" onClick={() => setOptions(true)}>Program settings</Button></PanelTitle>
        <h3>{phases[plan.phase]}</h3><p>{phaseFocus[plan.phase]}</p>
        {plan.phaseStart ? <p className="muted">Started {formatDay(plan.phaseStart)} · {progress.reports} eligible reports · {progress.rate.value === null ? 'Adherence unavailable' : Math.round(progress.rate.value) + '% adherence'}</p>
          : <p className="muted">Start a baseline whenever you are ready. The program and the example library are optional.</p>}
        <p>{plan.paused ? 'Training paused.' : inRecovery ? 'Recovery through ' + formatDay(plan.recoveryUntil!) : plan.maintain ? 'Maintaining the current phase.' :
          progress.ready ? 'Your reports meet the progression guideline. You can stay here or approve the next phase.' : 'Keep the work manageable. Progression uses elapsed time, reported adherence, effort, and recovery.'}</p>
        {progress.rising && <p>Recent exhaustion ratings rose. Consider staying at this level or scheduling recovery.</p>}
        <div className="button-row">
          {!plan.phaseStart && <Button onClick={() => void mutate((work) => { changePhase(work.reinforcement, day, 'start') })}>Start baseline</Button>}
          {progress.ready && <Button onClick={() => void mutate((work, when) => { changePhase(work.reinforcement, todayInWorkspace(work, when), 'advance') })}>Approve next phase</Button>}
          {plan.phase > 0 && <Button tone="secondary" onClick={() => void mutate((work) => { changePhase(work.reinforcement, day, 'reduce') })}>Return to previous phase</Button>}
        </div>
        <div className="intent-form"><Toggle label="Pause training" checked={plan.paused} change={(on) => void mutate((work) => { work.reinforcement.training.paused = on })} />
          <Toggle label="Maintain this phase" checked={plan.maintain} change={(on) => void mutate((work) => { work.reinforcement.training.maintain = on })} /></div>
      </section>
      <section className="panel intent-panel"><PanelTitle title="Today’s challenges" />
        {rest && <p>Today is a planned rest day.</p>}
        {!state.attempts.some((row) => row.day === day) && <Empty title="No challenges assigned today"><p>Choose one manageable action from the library.</p></Empty>}
        <div className="intent-list">{state.attempts.filter((row) => row.day === day).map((row) => {
          const item = state.challenges.find((challenge) => challenge.id === row.challengeId)
          return <article key={row.id}><div><h3>{item?.title ?? 'Challenge'}</h3><small>{row.result === 'pending' ? 'Ready to report' : row.result}</small>{item?.minimum && <p>{item.minimum}</p>}</div>
            <Button tone="secondary" onClick={() => setAttempt(row)}>{row.result === 'pending' ? 'Report challenge' : 'Edit report'}</Button></article>
        })}</div>
      </section>
    </div>
    <section className="panel intent-panel"><PanelTitle title="Challenge library"><Button onClick={() => setEditing(blankChallenge())}>New challenge</Button></PanelTitle>
      <p className="muted">Choose an effort you can attempt comfortably. Increase one dimension at a time and use the minimum version or a rest day when needed.</p>
      <div className="button-row intent-actions"><Button tone="secondary" onClick={() => void mutate((work) => loadChallengeLibrary(work.reinforcement))}>Add editable examples</Button></div>
      <Field label="Filter category"><select value={filter} onChange={(e) => setFilter(e.target.value)}><option value="">All categories</option>{categories.map((item) => <option key={item}>{item}</option>)}</select></Field>
      <output>{message}</output>
      <div className="intent-list">{available.map((item) => <article key={item.id}><div><h3>{item.title}</h3><small>{item.category} · {item.level} · {item.minutes} min{item.archived && ' · Archived'}</small>
        <details><summary>Challenge details</summary><p>{item.description}</p>{item.minimum && <p>Minimum action: {item.minimum}</p>}{item.criteria && <p>Completion: {item.criteria}</p>}{item.safety && <p>{item.safety}</p>}</details></div>
        <div className="button-row"><Button tone="secondary" onClick={() => setEditing(item)}>Edit</Button>
          <Button tone="quiet" disabled={item.archived || plan.paused || rest || inRecovery || !plan.categories.includes(item.category)} onClick={() => void assign(item)}>Add to today</Button></div>
      </article>)}</div>
    </section>
    {editing && <ChallengeForm value={editing} close={() => setEditing(null)} />}
    {attempt && <AttemptForm value={attempt} close={() => setAttempt(null)} />}
    {options && <TrainingOptions value={plan} day={day} close={() => setOptions(false)} />}
  </div>
}

function ChallengeForm({ value, close }: { value: Challenge; close: () => void }) {
  const { data, mutate } = useWorkspace()
  const [item, setItem] = useState(value)
  const [error, setError] = useState('')
  const editing = data.reinforcement.challenges.some((row) => row.id === value.id)
  async function save(event: FormEvent) {
    event.preventDefault()
    const parsed = challengeSchema.safeParse(item)
    if (!parsed.success) { setError('Enter a title and check the duration and frequency.'); return }
    const increases = [item.minutes > value.minutes, item.frequency > value.frequency, levels.indexOf(item.level) > levels.indexOf(value.level)]
    if (editing && increases.filter(Boolean).length > 1) { setError('Increase duration, frequency, or difficulty one at a time.'); return }
    if (await mutate((work) => {
      const list = work.reinforcement.challenges
      const existing = list.find((row) => row.id === item.id)
      if (existing) Object.assign(existing, parsed.data)
      else list.push(parsed.data)
    })) close()
  }
  return <Modal title={editing ? 'Edit challenge' : 'New challenge'} close={close}><form onSubmit={save}>
    <div className="dialog-body intent-form">
      <Field label="Challenge title"><input required autoFocus maxLength={150} value={item.title} onChange={(e) => setItem({ ...item, title: e.target.value })} /></Field>
      <div className="intent-form-grid">
        <Field label="Effort category"><select value={item.category} onChange={(e) => setItem({ ...item, category: e.target.value as Challenge['category'] })}>{categories.map((category) => <option key={category}>{category}</option>)}</select></Field>
        <Field label="Difficulty"><select value={item.level} onChange={(e) => setItem({ ...item, level: e.target.value as Challenge['level'] })}>{levels.map((level) => <option key={level}>{level}</option>)}</select></Field>
        <Field label="Duration in minutes"><input required type="number" min={1} max={180} value={item.minutes} onChange={(e) => setItem({ ...item, minutes: e.target.valueAsNumber })} /></Field>
        <Field label="Times per rolling week"><input required type="number" min={1} max={7} value={item.frequency} onChange={(e) => setItem({ ...item, frequency: e.target.valueAsNumber })} /></Field>
        <Field label="Linked directive"><select value={item.directiveId ?? ''} onChange={(e) => setItem({ ...item, directiveId: e.target.value || null })}><option value="">None</option>{data.reinforcement.directives.map((row) => <option key={row.id} value={row.id}>{row.title}</option>)}</select></Field>
        <Field label="Linked intention"><select value={item.intentionId ?? ''} onChange={(e) => setItem({ ...item, intentionId: e.target.value || null })}><option value="">None</option>{data.reinforcement.intentions.map((row) => <option key={row.id} value={row.id}>{row.action}</option>)}</select></Field>
      </div>
      {([['description', 'Description'], ['benefit', 'Why practice it?'], ['minimum', 'Minimum version'], ['criteria', 'Completion criteria'], ['conditions', 'When and where'], ['safety', 'Personal limits and recovery']] as const).map(([key, label]) =>
        <Field key={key} label={label}><textarea rows={2} maxLength={2000} value={item[key]} onChange={(e) => setItem({ ...item, [key]: e.target.value })} /></Field>)}
      <Toggle label="Archive challenge" checked={item.archived} change={(archived) => setItem({ ...item, archived })} /><ErrorText>{error}</ErrorText>
    </div><div className="dialog-footer"><Button type="submit">Save challenge</Button></div>
  </form></Modal>
}

function AttemptForm({ value, close }: { value: Attempt; close: () => void }) {
  const mutate = useWorkspace((state) => state.mutate)
  const [item, setItem] = useState(value)
  async function save(event: FormEvent) {
    event.preventDefault()
    const parsed = attemptSchema.safeParse(item)
    if (!parsed.success) return
    if (await mutate((work, when) => {
      const row = work.reinforcement.attempts.find((entry) => entry.id === value.id)
      if (row) Object.assign(row, parsed.data, { reportedAt: item.result === 'pending' ? null : iso(when) })
    })) close()
  }
  return <Modal compact title="Challenge report" close={close}><form onSubmit={save}>
    <div className="dialog-body intent-form"><Field label="Result"><select value={item.result} onChange={(e) => setItem({ ...item, result: e.target.value as Attempt['result'] })}>
      <option value="pending">Pending</option><option value="completed">Completed</option><option value="minimum">Did the minimum</option><option value="skipped">Skipped</option><option value="rest">Rest or recovery</option></select></Field>
      <div className="intent-form-grid">{([['anticipated', 'Anticipated discomfort', 10], ['experienced', 'Experienced discomfort', 10], ['exhaustion', 'Exhaustion', 10], ['minutes', 'Minutes practiced', 180]] as const).map(([key, label, max]) =>
        <Field key={key} label={label} hint={max === 10 ? 'Optional · 0 to 10' : 'Optional'}><input type="number" min={0} max={max} value={item[key] ?? ''} onChange={(e) => setItem({ ...item, [key]: e.target.value ? e.target.valueAsNumber : null })} /></Field>)}</div>
      <Field label="Private notes"><textarea rows={2} maxLength={2000} value={item.notes} onChange={(e) => setItem({ ...item, notes: e.target.value })} /></Field>
    </div><div className="dialog-footer"><Button type="submit">Save challenge report</Button></div></form></Modal>
}

function TrainingOptions({ value, day, close }: { value: Reinforcement['training']; day: string; close: () => void }) {
  const mutate = useWorkspace((state) => state.mutate)
  const [options, setOptions] = useState(value)
  const [error, setError] = useState('')
  async function save(event: FormEvent) {
    event.preventDefault()
    const parsed = trainingSchema.safeParse(options)
    if (!parsed.success) { setError('Check the date, year, and progression limits.'); return }
    if (await mutate((work) => {
      const plan = work.reinforcement.training
      const { phaseStart, templateYear, minimumDays, adherence, challengeLimit, categories, recoveryUntil, baseline } = parsed.data
      Object.assign(plan, { templateYear, minimumDays, adherence, challengeLimit, categories, recoveryUntil, baseline })
      if (!plan.phaseStart && phaseStart) changePhase(work.reinforcement, phaseStart, 'start')
    })) close()
  }
  return <Modal title="Training program settings" close={close}><form onSubmit={save}>
    <div className="dialog-body intent-form">
      <Button tone="secondary" disabled={Boolean(value.phaseStart)} onClick={() => setOptions({ ...options, templateYear: 2027, phaseStart: '2027-01-01', minimumDays: 14, adherence: 80 })}>Use the 2027 starting template</Button>
      <div className="intent-form-grid">
        <Field label="Program start"><input type="date" disabled={Boolean(value.phaseStart)} value={options.phaseStart ?? ''} onChange={(e) => setOptions({ ...options, phaseStart: e.target.value || null })} /></Field>
        <Field label="Template year"><input type="number" min={1900} max={2200} value={options.templateYear ?? ''} onChange={(e) => setOptions({ ...options, templateYear: e.target.value ? +e.target.value : null })} /></Field>
        <Field label="Recovery through"><input type="date" min={day} value={options.recoveryUntil ?? ''} onChange={(e) => setOptions({ ...options, recoveryUntil: e.target.value || null })} /></Field>
        {([['minimumDays', 'Minimum days per phase', 90], ['adherence', 'Adherence guideline (%)', 100], ['challengeLimit', 'Manageable effort and exhaustion limit', 10]] as const).map(([key, label, max]) =>
          <Field key={key} label={label}><input required type="number" min={1} max={max} value={options[key]} onChange={(e) => setOptions({ ...options, [key]: e.target.valueAsNumber })} /></Field>)}
      </div>
      <fieldset className="intent-days"><legend>Enabled categories</legend>{categories.map((item) => <Toggle key={item} label={item} checked={options.categories.includes(item)} change={(on) => setOptions({ ...options, categories: on ? [...options.categories, item] : options.categories.filter((category) => category !== item) })} />)}</fieldset>
      <div className="intent-form-grid">{([['wakeDelay', 'Minutes before beginning your morning'], ['unstimulated', 'Minutes comfortable without stimulation']] as const).map(([key, label]) =>
        <Field key={key} label={label}><input type="number" min={0} max={180} value={options.baseline[key] ?? ''} onChange={(e) => setOptions({ ...options, baseline: { ...options.baseline, [key]: e.target.value ? +e.target.value : null } })} /></Field>)}</div>
      <Field label="Which situations do you tend to avoid?"><textarea maxLength={2000} rows={2} value={options.baseline.avoidance} onChange={(e) => setOptions({ ...options, baseline: { ...options.baseline, avoidance: e.target.value } })} /></Field>
      <ErrorText>{error}</ErrorText>
    </div><div className="dialog-footer"><Button type="submit">Save program settings</Button></div>
  </form></Modal>
}
