import { useState } from 'react'
import { Activity, Droplets, Dumbbell, HeartPulse, Moon, Plus, Trash2, Utensils } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useWorkspace } from '../app/workspace'
import { Button, Empty, ErrorText, Field, Heading, Modal, PanelTitle } from '../components/ui'
import { addDays, atLocal, formatDay, formatTime, localDay, localTime } from '../domain/calendar'
import { instant, iso, newId, wellnessKinds, wellnessSchema, type WellnessEntry } from '../domain/model'

const icons = { Meal: Utensils, Hydration: Droplets, Workout: Dumbbell, Sleep: Moon, 'Rest day': HeartPulse }
const units = { Meal: '', Hydration: 'mL', Workout: 'min', Sleep: 'h', 'Rest day': '' }

export default function Wellness() {
  const { data, now, mutate } = useWorkspace()
  const prefs = data.preferences!
  const today = localDay(now, prefs.zone)
  const [filter, setFilter] = useState<WellnessEntry['kind'] | 'All'>('All')
  const [chart, setChart] = useState<'Sleep' | 'Hydration' | 'Workout'>('Sleep')
  const [editing, setEditing] = useState<WellnessEntry | null>(null)
  const [remove, setRemove] = useState<WellnessEntry | null>(null)
  const [error, setError] = useState('')
  const entries = data.wellness.filter((entry) => filter === 'All' || entry.kind === filter).sort((a, b) => instant(b.at) - instant(a.at))
  const trend = Array.from({ length: 7 }, (_, index) => {
    const day = addDays(today, index - 6)
    const values = data.wellness.filter((entry) => entry.kind === chart && localDay(instant(entry.at), prefs.zone) === day)
    return { day: formatDay(day, { weekday: 'short' }), amount: values.length ? values.reduce((sum, entry) => sum + entry.amount, 0) : null }
  })
  function add(kind: WellnessEntry['kind']) {
    setError(''); setEditing({ id: newId(), at: iso(now), kind, title: '', notes: '', amount: 0, energy: 0, sets: 0, reps: 0, resistance: '' })
  }
  return <>
    <Heading title="Wellness" description="Keep a private record of meals, movement, hydration, and recovery."><Button onClick={() => add('Meal')}><Plus size={17} /> Log entry</Button></Heading>
    <div className="wellness-actions">{wellnessKinds.map((kind) => {
      const Icon = icons[kind]
      return <Button key={kind} tone="secondary" onClick={() => add(kind)}><Icon size={17} /> Log {kind.toLowerCase()}</Button>
    })}</div>
    <div className="content-grid">
      <section className="panel padded-panel">
        <PanelTitle title="Private journal" icon={<HeartPulse size={17} />}><select className="compact-input" aria-label="Filter journal" value={filter} onChange={(event) => setFilter(event.target.value as typeof filter)}><option>All</option>{wellnessKinds.map((kind) => <option key={kind}>{kind}</option>)}</select></PanelTitle>
        {!entries.length && <Empty title="No wellness entries yet" icon={<HeartPulse size={21} />}>Log something you’d like to keep track of.</Empty>}
        <div className="history-list">{entries.slice(0, 50).map((entry) => {
          const Icon = icons[entry.kind]
          return <div key={entry.id}><Icon size={18} /><span><button className="plain-button" onClick={() => { setError(''); setEditing(entry) }}>{entry.title}</button><small>{entry.kind} · {formatDay(localDay(instant(entry.at), prefs.zone))} · {formatTime(entry.at, prefs)}</small></span>
            {entry.amount > 0 && <b>{entry.amount} {units[entry.kind]}</b>}
            <button className="icon-button" aria-label={'Delete ' + entry.title} onClick={() => setRemove(entry)}><Trash2 size={15} /></button></div>
        })}</div>
      </section>
      <section className="panel padded-panel"><PanelTitle title="Seven-day trend" icon={<Activity size={17} />}><select className="compact-input" aria-label="Trend metric" value={chart} onChange={(event) => setChart(event.target.value as typeof chart)}><option>Sleep</option><option>Hydration</option><option>Workout</option></select></PanelTitle>
        {!trend.some((item) => item.amount !== null) ? <Empty title="No entries for this trend" icon={<Activity size={21} />} /> : <div className="chart-container" aria-label={chart + ' trend'} role="img">
          <ResponsiveContainer width="100%" height="100%" minWidth={0}><BarChart data={trend} margin={{ left: -10, right: 10, top: 12 }}><CartesianGrid stroke="#273449" vertical={false} strokeDasharray="3 5" /><XAxis dataKey="day" tick={{ fill: '#8292aa', fontSize: 11 }} tickLine={false} axisLine={false} /><YAxis tick={{ fill: '#8292aa', fontSize: 11 }} tickLine={false} axisLine={false} /><Tooltip formatter={(value) => [String(value) + ' ' + units[chart], chart]} contentStyle={{ background: '#111c31', borderColor: '#2b3a56' }} /><Bar dataKey="amount" fill="#6c95fe" radius={[4, 4, 0, 0]} isAnimationActive={false} /></BarChart></ResponsiveContainer>
        </div>}
      </section>
    </div>
    {editing && <Modal title="Wellness entry" close={() => setEditing(null)}><form className="dialog-body form-stack" onSubmit={(event) => {
      event.preventDefault()
      const parsed = wellnessSchema.safeParse({ ...editing, title: editing.title.trim() || editing.kind })
      if (!parsed.success) { setError(parsed.error.issues[0].message); return }
      void mutate((draft) => {
        draft.wellness = [...draft.wellness.filter((entry) => entry.id !== editing.id), parsed.data]
      }).then((ok) => { if (ok) setEditing(null); else setError(useWorkspace.getState().error) })
    }}>
      <div className="form-grid"><Field label="Entry type"><select value={editing.kind} onChange={(event) => setEditing({ ...editing, kind: event.target.value as WellnessEntry['kind'], amount: 0 })}>{wellnessKinds.map((kind) => <option key={kind}>{kind}</option>)}</select></Field>
        <Field label="Date and time"><input type="datetime-local" required value={localDay(instant(editing.at), prefs.zone) + 'T' + localTime(instant(editing.at), prefs.zone)} onChange={(event) => {
          const value = event.target.value
          if (value) setEditing({ ...editing, at: iso(atLocal(value.slice(0, 10), value.slice(11, 16), prefs.zone)) })
        }} /></Field></div>
      <Field label={editing.kind === 'Workout' ? 'Exercise or workout' : 'Title'}><input value={editing.title} maxLength={150} onChange={(event) => setEditing({ ...editing, title: event.target.value })} /></Field>
      {units[editing.kind] && <Field label={editing.kind === 'Hydration' ? 'Volume (mL)' : 'Duration (' + units[editing.kind] + ')'}><input type="number" min={0} step="0.1" max={editing.kind === 'Sleep' ? 24 : 20000} value={editing.amount} onChange={(event) => setEditing({ ...editing, amount: Number(event.target.value) })} /></Field>}
      {editing.kind === 'Workout' && <div className="form-grid"><Field label="Sets"><input type="number" min={0} max={100} value={editing.sets} onChange={(event) => setEditing({ ...editing, sets: Number(event.target.value) })} /></Field><Field label="Repetitions"><input type="number" min={0} max={1000} value={editing.reps} onChange={(event) => setEditing({ ...editing, reps: Number(event.target.value) })} /></Field><Field label="Weight or resistance"><input maxLength={100} value={editing.resistance} onChange={(event) => setEditing({ ...editing, resistance: event.target.value })} /></Field></div>}
      {['Sleep', 'Rest day'].includes(editing.kind) && <Field label="Energy level"><select value={editing.energy} onChange={(event) => setEditing({ ...editing, energy: Number(event.target.value) })}><option value={0}>Unspecified</option>{[1, 2, 3, 4, 5].map((value) => <option key={value}>{value}</option>)}</select></Field>}
      <Field label={editing.kind === 'Meal' ? 'Meal notes or optional nutrients' : 'Notes'}><textarea rows={3} maxLength={4000} value={editing.notes} onChange={(event) => setEditing({ ...editing, notes: event.target.value })} /></Field>
      <ErrorText>{error}</ErrorText><div className="button-row end"><Button type="submit">Save entry</Button></div>
    </form></Modal>}
    {remove && <Modal compact title="Delete wellness entry?" close={() => setRemove(null)}><div className="dialog-body form-stack"><p>Remove “{remove.title}” from your journal?</p><div className="button-row end"><Button tone="quiet" onClick={() => setRemove(null)}>Cancel</Button><Button tone="danger" onClick={() => void mutate((draft) => {
      draft.wellness = draft.wellness.filter((entry) => entry.id !== remove.id)
    }).then((ok) => { if (ok) setRemove(null) })}>Delete entry</Button></div></div></Modal>}
  </>
}
