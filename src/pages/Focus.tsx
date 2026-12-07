import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Crosshair, History, Pause, Play, Square, Timer } from 'lucide-react'
import { useWorkspace } from '../app/workspace'
import { Button, Empty, Field, Heading, Modal, PanelTitle } from '../components/ui'
import { formatDay, localDay } from '../domain/calendar'
import { elapsedFocus, finishFocus, startFocus, toggleFocus } from '../domain/focus'
import { openCheck } from '../domain/checkins'
import { instant, type FocusSession } from '../domain/model'

const modes: FocusSession['mode'][] = ['Pomodoro', 'Countdown', 'Stopwatch']

export default function Focus() {
  const { data, now, mutate, mode: workspaceMode } = useWorkspace()
  const prefs = data.preferences!
  const today = localDay(now, prefs.zone)
  const navigate = useNavigate()
  const [mode, setMode] = useState<FocusSession['mode']>('Pomodoro')
  const [minutes, setMinutes] = useState(45)
  const [task, setTask] = useState('')
  const [review, setReview] = useState<string | null>(null)
  const [reflection, setReflection] = useState('')
  const active = data.sessions.find((entry) => !entry.endedAt)
  const history = data.sessions.filter((entry) => entry.endedAt).reverse()
  const ended = data.sessions.find((entry) => entry.id === review)
  const remaining = active
    ? (active.target ? active.target - elapsedFocus(active, now) : elapsedFocus(active, now))
    : mode === 'Stopwatch' ? 0 : (mode === 'Pomodoro' ? 25 : minutes) * 60_000
  const seconds = Math.max(0, active?.target ? Math.ceil(remaining / 1000) : Math.floor(remaining / 1000))
  const timer = String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0')
  const available = data.tasks.filter((entry) => entry.day === today && !entry.deletedAt && ['Planned', 'In progress'].includes(entry.status))

  function reflect(session: FocusSession) {
    setReflection(session.reflection); setReview(session.id)
  }

  return <>
    <Heading title="Focus Mode" description="Set aside time for one task and record what you accomplished." />
    {workspaceMode === 'demo' && <p className="callout">The demo clock is fixed. Start your workspace to use the live timer.</p>}
    <div className="content-grid">
      <section className="panel focus-panel">
        <PanelTitle title="Focus timer" icon={<Crosshair size={18} />} />
        <div className="segment" aria-label="Timer mode">{modes.map((entry) => <button key={entry} aria-pressed={(active?.mode ?? mode) === entry} disabled={Boolean(active)} onClick={() => setMode(entry)}>{entry}</button>)}</div>
        <div className="focus-clock"><Timer size={22} /><time>{timer}</time><span>{active ? active.resumedAt ? 'In session' : 'Paused' : 'Ready to focus'}</span></div>
        <form className="form-stack" onSubmit={(event) => {
          event.preventDefault()
          void mutate((draft, when) => startFocus(draft, task || null, mode, minutes, when))
        }}>
          {!active && <Field label="Linked task"><select value={task} onChange={(event) => setTask(event.target.value)}><option value="">No linked task</option>{available.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></Field>}
          {!active && mode === 'Countdown' && <Field label="Duration in minutes"><input type="number" min={1} max={240} required value={minutes || ''} onChange={(event) => setMinutes(Number(event.target.value))} /></Field>}
          <div className="button-row center">{active ? <>
            <Button tone="secondary" onClick={() => void mutate((draft, when) => { const session = draft.sessions.find((entry) => entry.id === active.id); if (session) toggleFocus(session, when) })}>{active.resumedAt ? <Pause size={16} /> : <Play size={16} />} {active.resumedAt ? 'Pause' : 'Resume'}</Button>
            <Button onClick={() => reflect(active)}><Square size={15} /> Finish session</Button>
          </> : <Button type="submit"><Play size={16} /> Start focus</Button>}</div>
        </form>
      </section>
      <section className="panel padded-panel">
        <PanelTitle title="Session history" icon={<History size={17} />} />
        {history.length ? <div className="history-list">{history.slice(0, 30).map((entry) => <div key={entry.id}><Timer size={17} /><span><strong>{data.tasks.find((item) => item.id === entry.taskId)?.title ?? entry.mode}</strong><small>{formatDay(localDay(instant(entry.startedAt), prefs.zone))} · {Math.round(entry.elapsed / 60_000)} min</small></span><Button tone="secondary" onClick={() => reflect(entry)}>{entry.reflection ? 'View reflection' : 'Reflect'}</Button></div>)}</div>
          : <Empty title="No completed sessions" icon={<Timer size={21} />}>Start the timer to record your first focus session.</Empty>}
      </section>
    </div>
    {ended && <Modal compact title="Session reflection" close={() => setReview(null)}><form className="dialog-body form-stack" onSubmit={(event) => {
      event.preventDefault()
      const checkIn = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'check'
      let id = ''
      void mutate((draft, when) => {
        const session = draft.sessions.find((entry) => entry.id === ended.id)
        if (!session) return
        if (!session.endedAt) finishFocus(session, when, reflection)
        else session.reflection = reflection.trim()
        if (checkIn) id = openCheck(draft, when, session.taskId)
      }).then((ok) => { if (ok) { setReview(null); if (id) navigate('/check-ins?id=' + encodeURIComponent(id)) } })
    }}><Field label="What did you accomplish?"><textarea rows={4} maxLength={4000} value={reflection} onChange={(event) => setReflection(event.target.value)} /></Field>
      <div className="button-row end"><Button type="submit" tone="secondary" value="check">Save and check in</Button><Button type="submit">Save session</Button></div>
    </form></Modal>}
  </>
}
