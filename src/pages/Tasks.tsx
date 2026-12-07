import { useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowRight, CalendarDays, Check, ChevronLeft, ChevronRight, ClipboardList, GripVertical, Pencil, Plus, Repeat2, Trash2 } from 'lucide-react'
import { useWorkspace } from '../app/workspace'
import { Button, Empty, ErrorText, Field, Heading, Modal } from '../components/ui'
import { addDays, atLocal, formatDay, formatTime, localDay } from '../domain/calendar'
import { newId, categories, priorities, taskInputSchema, taskStates, type Task, type TaskInput, type TaskState } from '../domain/model'
import { expandRecurring, moveTask, saveTask, taskDisplayStatus, templateInput, updateTask } from '../domain/tasks'

export function TaskEditor({ day, item, close }: { day: string; item?: Task; close: () => void }) {
  const { data, mutate } = useWorkspace()
  const [value, set] = useState<TaskInput>(() => item ?? templateInput(data, day))
  const [status, setStatus] = useState<TaskState>(item?.status ?? 'Planned')
  const [completion, setCompletion] = useState(item?.completionNotes ?? '')
  const [reason, setReason] = useState('')
  const [subtasks, setSubtasks] = useState(() => (item?.subtasks ?? []).map((entry) => ({ ...entry, key: newId() })))
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [details, setDetails] = useState(Boolean(item))
  const change = <K extends keyof TaskInput>(key: K, next: TaskInput[K]) => set((previous) => ({ ...previous, [key]: next }))

  async function submit(event: FormEvent) {
    event.preventDefault()
    const clean = taskInputSchema.safeParse({ ...value, subtasks: subtasks.filter((task) => task.title.trim()) })
    if (!clean.success) { setError(clean.error.issues[0].message); return }
    if (status === 'Excused' && item?.status !== 'Excused' && !reason.trim()) { setError('Enter a reason for excusing this commitment.'); return }
    setSaving(true)
    if (await mutate((draft, now) => {
      const task = saveTask(draft, clean.data, now, item?.id)
      if (status !== task.status || (status === 'Completed' && completion !== task.completionNotes)) {
        updateTask(draft, task.id, status, now, status === 'Completed' ? completion : reason)
      }
    })) close()
    else { setError(useWorkspace.getState().error); setSaving(false) }
  }

  return <Modal title={item ? 'Edit task' : 'New task'} close={close}>
    <form className="dialog-body form-stack" onSubmit={(event) => void submit(event)}>
      <Field label="Title"><input autoFocus required value={value.title} maxLength={150} placeholder="What will you work on?" onChange={(event) => change('title', event.target.value)} /></Field>
      {!item && data.templates.length > 0 && <Field label="Task template"><select defaultValue="" onChange={(event) => {
        const next = templateInput(data, day, event.target.value)
        set(next); setSubtasks(next.subtasks.map((entry) => ({ ...entry, key: newId() })))
      }}><option value="">Start from a blank task</option>{data.templates.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select></Field>}
      <div className="form-grid">
        <Field label="Date"><input type="date" required value={value.day} onChange={(event) => change('day', event.target.value)} /></Field>
        <Field label="Due time"><input type="time" value={value.due ?? ''} onChange={(event) => change('due', event.target.value || null)} /></Field>
        <Field label="Category"><input list="task-categories" required value={value.category} maxLength={150} onChange={(event) => change('category', event.target.value)} />
          <datalist id="task-categories">{[...new Set([...categories, ...data.tasks.map((entry) => entry.category)])].map((entry) => <option key={entry} value={entry} />)}</datalist></Field>
        <Field label="Priority"><select value={value.priority} onChange={(event) => change('priority', event.target.value as TaskInput['priority'])}>{priorities.map((entry) => <option key={entry}>{entry}</option>)}</select></Field>
      </div>
      <label className="checkbox-row"><input type="checkbox" checked={value.scored} onChange={(event) => change('scored', event.target.checked)} /><span><strong>Scored commitment</strong><small>Eligible when included in a locked daily plan.</small></span></label>
      <button type="button" className="text-action" aria-expanded={details} onClick={() => setDetails(!details)}>{details ? 'Hide task details' : 'More task details'} <ChevronRight size={15} /></button>
      {details && <div className="form-stack">
        <Field label="Description"><textarea rows={2} value={value.description} maxLength={4000} onChange={(event) => change('description', event.target.value)} /></Field>
        <Field label="Definition of completion"><textarea rows={2} value={value.criteria} maxLength={4000} onChange={(event) => change('criteria', event.target.value)} /></Field>
        <div className="form-grid">
          <Field label="Start time"><input type="time" value={value.start ?? ''} onChange={(event) => change('start', event.target.value || null)} /></Field>
          <Field label="Estimated minutes"><input type="number" min="1" max="1440" required value={value.estimate || ''} onChange={(event) => change('estimate', Number(event.target.value))} /></Field>
          <Field label="Recurrence"><select value={value.recurrence} onChange={(event) => change('recurrence', event.target.value as TaskInput['recurrence'])}><option value="none">Does not repeat</option><option value="daily">Daily</option><option value="weekdays">Weekdays</option><option value="weekly">Weekly</option></select></Field>
          <Field label="Task-specific check-in"><input type="time" value={value.checkpoint ?? ''} onChange={(event) => change('checkpoint', event.target.value || null)} /></Field>
        </div>
        <label className="checkbox-row"><input type="checkbox" checked={value.deadlineCheck} onChange={(event) => change('deadlineCheck', event.target.checked)} /> Check in at the deadline</label>
        {subtasks.map((subtask, index) => <div className="inline-form" key={subtask.key}>
          <input type="checkbox" aria-label={'Complete subtask ' + (index + 1)} checked={subtask.done} onChange={(event) => setSubtasks((items) => items.map((entry) => entry.key === subtask.key ? { ...entry, done: event.target.checked } : entry))} />
          <input aria-label={'Subtask ' + (index + 1)} value={subtask.title} maxLength={150} onChange={(event) => setSubtasks((items) => items.map((entry) => entry.key === subtask.key ? { ...entry, title: event.target.value } : entry))} />
          <button type="button" className="icon-button" aria-label={'Remove subtask ' + (index + 1)} onClick={() => setSubtasks((items) => items.filter((entry) => entry.key !== subtask.key))}><Trash2 size={16} /></button>
        </div>)}
        {subtasks.length < 40 && <Button tone="secondary" onClick={() => setSubtasks((items) => [...items, { key: newId(), title: '', done: false }])}><Plus size={15} /> Add subtask</Button>}
        {item && <Field label="Status"><select value={status} onChange={(event) => setStatus(event.target.value as TaskState)}>{taskStates.filter((entry) => entry !== 'Rescheduled' || item.status === 'Rescheduled').map((entry) => <option key={entry}>{entry}</option>)}</select></Field>}
        {status === 'Excused' && item?.status !== 'Excused' && <Field label="Reason for excusing"><textarea required rows={2} maxLength={4000} value={reason} onChange={(event) => setReason(event.target.value)} /></Field>}
        {status === 'Completed' && <Field label="Completion notes"><textarea rows={2} value={completion} maxLength={4000} onChange={(event) => setCompletion(event.target.value)} /></Field>}
      </div>}
      <ErrorText>{error}</ErrorText>
      <div className="button-row end">
        {item && <Button tone="secondary" onClick={() => void mutate((draft) => {
          const input = taskInputSchema.parse(value)
          draft.templates.push({ id: newId(), name: input.title, task: input })
        }).then((ok) => { if (ok) close() })}>Save as template</Button>}
        <Button tone="quiet" onClick={close}>Cancel</Button><Button type="submit" disabled={saving}>{saving ? 'Saving…' : item ? 'Save task' : 'Create task'}</Button>
      </div>
    </form>
  </Modal>
}

export default function Tasks() {
  const { data, now, mutate } = useWorkspace()
  const prefs = data.preferences!
  const today = localDay(now, prefs.zone)
  const [params, setParams] = useSearchParams()
  const deepLink = data.tasks.find((entry) => entry.id === params.get('edit') && !entry.deletedAt)
  const requestedDay = params.get('day')
  const [day, setDay] = useState(deepLink?.day ?? (requestedDay && /^\d{4}-\d{2}-\d{2}$/.test(requestedDay) ? requestedDay : today))
  const [week, setWeek] = useState(false)
  const [category, setCategory] = useState('')
  const [priority, setPriority] = useState('')
  const [status, setStatus] = useState('')
  const [editing, setEditing] = useState<Task | 'create' | null>(null)
  const [remove, setRemove] = useState<Task | null>(null)
  const [drag, setDrag] = useState<string | null>(null)
  const [carry, setCarry] = useState<Task | null>(null)
  const [targetDate, setTargetDate] = useState(today)
  const days = week ? Array.from({ length: 7 }, (_, index) => addDays(day, index)) : [day]
  const all = data.tasks.filter((entry) => !entry.deletedAt)
  const filtered = all.filter((entry) => days.includes(entry.day) && (!category || entry.category === category)
    && (!priority || entry.priority === priority) && (!status || taskDisplayStatus(entry, data, now) === status))
    .sort((a, b) => a.day.localeCompare(b.day) || a.order - b.order)
  const activeEditor = editing ?? deepLink ?? (params.has('new') ? 'create' : null)

  function changeDate(next: string) {
    if (!next) return
    setDay(next)
    const end = week ? addDays(next, 6) : next
    if (end > today && end <= addDays(today, 45)) void mutate((draft, now) => expandRecurring(draft, end, now))
  }

  return <>
    <Heading title="My Tasks" description="Plan your workload and decide which tasks you’ll commit to."><Button onClick={() => setEditing('create')}><Plus size={17} /> New task</Button></Heading>
    <section className="panel list-panel">
      <div className="toolbar">
        <div className="date-navigation"><button className="icon-button" aria-label="Previous date" onClick={() => changeDate(addDays(day, week ? -7 : -1))}><ChevronLeft size={17} /></button>
          <label><CalendarDays size={16} /><input type="date" aria-label="Planner date" value={day} onChange={(event) => changeDate(event.target.value)} /></label>
          <button className="icon-button" aria-label="Next date" onClick={() => changeDate(addDays(day, week ? 7 : 1))}><ChevronRight size={17} /></button>
          <Button tone="quiet" onClick={() => changeDate(today)}>Today</Button></div>
        <div className="segment" aria-label="Planner view"><button aria-pressed={!week} onClick={() => setWeek(false)}>Day</button><button aria-pressed={week} onClick={() => {
          setWeek(true)
          const end = addDays(day, 6)
          if (end <= addDays(today, 45)) void mutate((draft, now) => expandRecurring(draft, end, now))
        }}>Week</button></div>
      </div>
      <div className="filters">
        <select aria-label="Filter by category" value={category} onChange={(event) => setCategory(event.target.value)}><option value="">All categories</option>{[...new Set(all.map((entry) => entry.category))].sort().map((entry) => <option key={entry}>{entry}</option>)}</select>
        <select aria-label="Filter by priority" value={priority} onChange={(event) => setPriority(event.target.value)}><option value="">All priorities</option>{priorities.map((entry) => <option key={entry}>{entry}</option>)}</select>
        <select aria-label="Filter by status" value={status} onChange={(event) => setStatus(event.target.value)}><option value="">All statuses</option>{[...taskStates, 'Overdue'].map((entry) => <option key={entry}>{entry}</option>)}</select>
      </div>
      {!filtered.length && <Empty title="No tasks for this view" icon={<ClipboardList size={22} />}>Choose another date or create a task.</Empty>}
      {days.map((date) => {
        const items = filtered.filter((entry) => entry.day === date)
        if (!items.length) return null
        return <div key={date}>{week && <h2 className="list-date">{formatDay(date, { weekday: 'long', month: 'short', day: 'numeric' })}</h2>}
          {items.map((item, index) => {
            const visibleStatus = taskDisplayStatus(item, data, now)
            const done = item.status === 'Completed'
            return <div className="task-line" key={item.id} onDragOver={(event) => { if (drag) event.preventDefault() }} onDrop={(event) => {
              event.preventDefault()
              if (drag) void mutate((draft, when) => moveTask(draft, drag, item.id, when))
              setDrag(null)
            }}>
              <button className="icon-button drag-handle" aria-label={'Reorder ' + item.title + ' using arrow keys'} draggable onDragStart={(event) => {
                event.dataTransfer.setData('text/plain', item.id); setDrag(item.id)
              }} onDragEnd={() => setDrag(null)} onKeyDown={(event) => {
                const target = event.key === 'ArrowUp' ? items[index - 1] : event.key === 'ArrowDown' ? items[index + 1] : undefined
                if (target) { event.preventDefault(); void mutate((draft, when) => moveTask(draft, item.id, target.id, when)) }
              }}><GripVertical size={17} /></button>
              <button className={'task-toggle' + (done ? ' is-completed' : '')} aria-label={(done ? 'Reopen ' : 'Complete ') + item.title} onClick={() => void mutate((draft, when) => { updateTask(draft, item.id, done ? 'Planned' : 'Completed', when) })}>{done && <Check size={14} />}</button>
              <div className="task-name"><button className="plain-button" onClick={() => setEditing(item)}>{item.title}</button><small>{item.category} · {item.estimate} min · {item.scored ? 'Scored commitment' : 'Reminder'} {item.recurrence !== 'none' && <Repeat2 size={13} aria-label="Recurring" />}</small></div>
              {item.due && <span className="task-due">{formatTime(atLocal(date, item.due, prefs.zone), prefs)}</span>}
              <span className={'status-label state-' + visibleStatus.toLowerCase().replaceAll(' ', '-')}>{visibleStatus}</span>
              <button className="icon-button" aria-label={'Move ' + item.title + ' to another date'} onClick={() => { setTargetDate(item.day < today ? today : addDays(item.day, 1)); setCarry(item) }}><ArrowRight size={16} /></button>
              <button className="icon-button" aria-label={'Edit ' + item.title} onClick={() => setEditing(item)}><Pencil size={15} /></button>
              <button className="icon-button" aria-label={'Delete ' + item.title} onClick={() => setRemove(item)}><Trash2 size={15} /></button>
            </div>
          })}</div>
      })}
    </section>
    {activeEditor && <TaskEditor key={activeEditor === 'create' ? 'new' : activeEditor.id} day={day} item={activeEditor === 'create' ? undefined : activeEditor}
      close={() => { setEditing(null); if (deepLink || params.has('new')) setParams({}) }} />}
    {carry && <Modal compact title="Move task" close={() => setCarry(null)}><form className="dialog-body form-stack" onSubmit={(event) => {
      event.preventDefault(); void mutate((draft, when) => { saveTask(draft, { ...carry, day: targetDate }, when, carry.id) }).then((ok) => { if (ok) setCarry(null) })
    }}><p>{carry.title}</p><Field label="New date"><input type="date" required value={targetDate} onChange={(event) => setTargetDate(event.target.value)} /></Field><div className="button-row end"><Button type="submit">Move task</Button></div></form></Modal>}
    {remove && <Modal compact title="Delete task?" close={() => setRemove(null)}><div className="dialog-body"><p>Remove “{remove.title}” from your planner? Committed plans retain their history.</p><div className="button-row end">
      <Button tone="quiet" onClick={() => setRemove(null)}>Cancel</Button><Button tone="danger" onClick={() => void mutate((draft, when) => { updateTask(draft, remove.id, 'Cancelled', when, 'Task deleted', true) }).then((ok) => { if (ok) setRemove(null) })}>Delete task</Button>
    </div></div></Modal>}
  </>
}
