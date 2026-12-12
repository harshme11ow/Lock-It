import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useWorkspace } from '../app/workspace'
import { formatDay } from '../domain/calendar'
import { iso } from '../domain/model'
import { activeDirectives, blankDirective, blankIntention, starterDirectives, triggerLabels } from '../domain/reinforcement'
import { directiveSchema, intentionSchema, triggerKinds, type Directive, type Intention } from '../domain/reinforcementModel'
import { windowsDesktop } from '../services/native'
import { Button, Empty, ErrorText, Field, Modal, PanelTitle } from './ui'

export const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export function Toggle({ label, checked, change, disabled }: { label: string; checked: boolean; change: (checked: boolean) => void; disabled?: boolean }) {
  return <label className="checkbox-row"><input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => change(e.target.checked)} />{label}</label>
}

export function Directives() {
  const { data, now, mutate } = useWorkspace()
  const [editing, setEditing] = useState<Directive | null>(null)
  const [archived, showArchived] = useState(false)
  const [error, setError] = useState('')
  const items = [...data.reinforcement.directives].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
  const current = items.filter((item) => !item.archivedAt)
  const active = activeDirectives(data.reinforcement)
  const visible = archived ? items.filter((item) => item.archivedAt) : current
  function edit(item: Directive) { setError(''); setEditing(item) }
  function archive(item: Directive) {
    void mutate((draft, when) => {
      const saved = draft.reinforcement.directives.find((row) => row.id === item.id)
      if (saved) { saved.archivedAt = saved.archivedAt ? null : iso(when); saved.updatedAt = iso(when) }
    })
  }
  function move(index: number, offset: number) {
    const order = current.map((row) => row.id)
    const [id] = order.splice(index, 1)
    order.splice(index + offset, 0, id)
    void mutate((draft, when) => order.forEach((id, position) => {
      const row = draft.reinforcement.directives.find((item) => item.id === id)
      if (row && row.order !== position) { row.order = position; row.updatedAt = iso(when) }
    }))
  }
  async function save(event: FormEvent) {
    event.preventDefault()
    const result = directiveSchema.safeParse(editing)
    if (!result.success) { setError('Enter a title and keep each note within 2,000 characters.'); return }
    if (await mutate((draft, when) => {
      const rows = draft.reinforcement.directives
      const existing = rows.find((row) => row.id === result.data.id)
      const value = { ...result.data, updatedAt: iso(when) }
      if (existing) Object.assign(existing, value)
      else rows.push(value)
    })) setEditing(null)
  }
  return <section className="panel intent-panel">
    <PanelTitle title="Personal directives"><Button onClick={() => edit(blankDirective(now, Math.max(-1, ...items.map((row) => row.order)) + 1))}>New directive</Button></PanelTitle>
    <p className="muted">Aim for three to five active principles. You have {active.length}. Pin the ones you want to see on Overview.</p>
    <div className="button-row intent-actions">
      <Button tone="secondary" onClick={() => void mutate((draft, when) => starterDirectives(draft.reinforcement, when))}>Add five editable starters</Button>
      <Button tone="quiet" onClick={() => showArchived(!archived)}>{archived ? 'Show current' : 'Show archived'}</Button>
    </div>
    {visible.length === 0 && <Empty title={archived ? 'No archived directives' : 'Make your first directive'} />}
    <div className="intent-list">{visible.map((item, index) => <article key={item.id}>
      <div><h3>{item.icon && item.icon + ' '}{item.title}</h3><p>{item.description}</p>
        <small>{item.archivedAt ? 'Archived' : item.active ? 'Active' : 'Inactive'}{item.pinned && !item.archivedAt ? ' · Pinned' : ''} · {data.reinforcement.intentions.filter((row) => row.directiveId === item.id).length} linked intentions</small></div>
      <div className="button-row">
        {!archived && <><Button tone="quiet" aria-label={'Move ' + item.title + ' up'} disabled={!index} onClick={() => move(index, -1)}>↑</Button>
          <Button tone="quiet" aria-label={'Move ' + item.title + ' down'} disabled={index === visible.length - 1} onClick={() => move(index, 1)}>↓</Button>
          <Button tone="secondary" onClick={() => edit(item)}>Edit</Button><Link to={'/intentions?tab=intentions&directive=' + item.id} className="button button-quiet">Add intention</Link></>}
        <Button tone="quiet" onClick={() => archive(item)}>{archived ? 'Restore' : 'Archive'}</Button>
      </div>
    </article>)}</div>
    {editing && <Modal title={items.some((item) => item.id === editing.id) ? 'Edit directive' : 'New directive'} close={() => setEditing(null)}>
      <form onSubmit={save}><div className="dialog-body intent-form">
        <Field label="Title"><input value={editing.title} maxLength={150} required autoFocus onChange={(e) => setEditing({ ...editing, title: e.target.value })} /></Field>
        <div className="intent-form-grid">
          <Field label="Priority"><select value={editing.priority} onChange={(e) => setEditing({ ...editing, priority: +e.target.value })}><option value={1}>Low</option><option value={2}>Normal</option><option value={3}>High</option></select></Field>
          <Field label="Icon or initial"><input maxLength={20} value={editing.icon} onChange={(e) => setEditing({ ...editing, icon: e.target.value })} /></Field>
          <Field label="Review date"><input type="date" value={editing.reviewDay ?? ''} onChange={(e) => setEditing({ ...editing, reviewDay: e.target.value || null })} /></Field>
        </div>
        {([['description', 'Short description'], ['explanation', 'What this means in practice'], ['reason', 'Why it matters'], ['goals', 'Related goals'], ['habits', 'Related habits']] as const).map(([key, label]) =>
          <Field key={key} label={label}><textarea rows={2} maxLength={2000} value={editing[key]} onChange={(e) => setEditing({ ...editing, [key]: e.target.value })} /></Field>)}
        <div className="button-row"><Toggle label="Active" checked={editing.active} change={(active) => setEditing({ ...editing, active })} />
          <Toggle label="Pin on Overview" checked={editing.pinned} change={(pinned) => setEditing({ ...editing, pinned })} />
          <Toggle label="Allow linked reminders" checked={editing.reminders} change={(reminders) => setEditing({ ...editing, reminders })} /></div>
        <ErrorText>{error}</ErrorText>
      </div><div className="dialog-footer"><Button type="submit">Save directive</Button></div></form>
    </Modal>}
  </section>
}

export function IntentionRules({ directive, report, done }: { directive: string | null; report: (item: Intention) => void; done: () => void }) {
  const { data, now, mutate } = useWorkspace()
  const store = data.reinforcement
  const [editing, setEditing] = useState<Intention | null>(() => directive ? blankIntention(now, directive) : null)
  const [app, setApp] = useState('')
  const [error, setError] = useState('')
  const [historyId, setHistoryId] = useState<string | null>(null)
  function edit(item: Intention) { setEditing(item); setApp(store.device.apps[item.id] ?? ''); setError('') }
  function close() { setEditing(null); done() }
  async function save(event: FormEvent) {
    event.preventDefault()
    const result = intentionSchema.safeParse(editing)
    if (!result.success) { setError('Enter a situation and action. Check the day, time, and text fields.'); return }
    if (result.data.trigger === 'foreground' && !/^[\w .-]+\.exe$/i.test(app.trim()) && (app.trim() || !store.intentions.some((item) => item.id === result.data.id))) {
      setError('Enter the Windows executable name, such as notepad.exe.'); return
    }
    if (await mutate((draft, when) => {
      const state = draft.reinforcement
      const existing = state.intentions.find((row) => row.id === result.data.id)
      const value = { ...result.data, updatedAt: iso(when) }
      if (existing) Object.assign(existing, value)
      else state.intentions.push(value)
      if (value.trigger === 'foreground' && app.trim()) state.device.apps[value.id] = app.trim().toLowerCase()
      else delete state.device.apps[value.id]
    })) close()
  }
  return <section className="panel intent-panel">
    <PanelTitle title="If–then intentions"><Button onClick={() => edit(blankIntention(now))}>New intention</Button></PanelTitle>
    {!store.intentions.length && <Empty title="Pair one situation with one action"><p>When I finish lunch, I will open my plan, because a clear next step makes the afternoon easier.</p></Empty>}
    <div className="intent-list">{store.intentions.map((item) => <article key={item.id}>
      <div><h3>{item.action}</h3><p>When {item.situation}{item.reason && ' · Because ' + item.reason}</p><small>{triggerLabels[item.trigger]}{item.trigger === 'time' && ' · ' + item.time} · {item.active ? 'Active' : 'Inactive'}</small>
        {item.directiveId && <small>{store.directives.find((row) => row.id === item.directiveId)?.title}</small>}
        {historyId === item.id && <div className="intent-form intent-action-history">
          {store.opportunities.some((row) => row.intentionId === item.id) ? [...store.opportunities].filter((row) => row.intentionId === item.id)
            .sort((a, b) => b.dueAt.localeCompare(a.dueAt)).map((row) => <div key={row.id}>
              <Link to={'/intentions?tab=intentions&event=' + row.id}>{formatDay(row.day)} · {row.status}</Link>
              <small>Awareness {row.awareness} · Execution {row.execution}{row.failure && ' · ' + row.failure}</small>
            </div>) : <p>No opportunities recorded for this rule.</p>}
        </div>}</div>
      <div className="button-row"><Button tone="secondary" onClick={() => edit(item)}>Edit</Button><Button tone="quiet" onClick={() => report(item)}>Check in</Button>
        <Button tone="quiet" aria-expanded={historyId === item.id} onClick={() => setHistoryId(historyId === item.id ? null : item.id)}>History</Button></div>
    </article>)}</div>
    {editing && <Modal title={store.intentions.some((item) => item.id === editing.id) ? 'Edit intention' : 'New intention'} close={close}>
      <form onSubmit={save}><div className="dialog-body intent-form">
        <Field label="When" hint="Name the moment in your own words."><input autoFocus required maxLength={150} value={editing.situation} onChange={(e) => setEditing({ ...editing, situation: e.target.value })} /></Field>
        <Field label="I will"><input required maxLength={150} value={editing.action} onChange={(e) => setEditing({ ...editing, action: e.target.value })} /></Field>
        <Field label="Because"><textarea rows={2} maxLength={2000} value={editing.reason} onChange={(e) => setEditing({ ...editing, reason: e.target.value })} /></Field>
        <Field label="Minimum viable action" hint="Choose a version you could start even on a difficult day."><input maxLength={2000} value={editing.minimum} onChange={(e) => setEditing({ ...editing, minimum: e.target.value })} /></Field>
        <div className="intent-form-grid"><Field label="Trigger"><select value={editing.trigger} onChange={(e) => setEditing({ ...editing, trigger: e.target.value as Intention['trigger'] })}>
          {triggerKinds.filter((kind) => kind !== 'foreground' || windowsDesktop || editing.trigger === kind).map((kind) => <option key={kind} value={kind}>{triggerLabels[kind]}</option>)}
        </select></Field>
        {editing.trigger === 'time' && <Field label="Local time"><input required type="time" value={editing.time} onChange={(e) => setEditing({ ...editing, time: e.target.value })} /></Field>}
        {editing.trigger === 'foreground' && <Field label="Windows app executable" hint="Enable local foreground app cues in Schedule. This name stays on this device."><input disabled={!windowsDesktop} maxLength={100} value={app} onChange={(e) => setApp(e.target.value)} /></Field>}</div>
        <fieldset className="intent-days"><legend>Applicable days</legend>{weekdays.map((label, index) => <Toggle key={label} label={label} checked={editing.days.includes(index)} change={(on) => setEditing({ ...editing, days: on ? [...editing.days, index] : editing.days.filter((day) => day !== index) })} />)}</fieldset>
        <div className="intent-form-grid">
          <Field label="Related directive"><select value={editing.directiveId ?? ''} onChange={(e) => setEditing({ ...editing, directiveId: e.target.value || null })}><option value="">None</option>{store.directives.map((item) => <option key={item.id} value={item.id}>{item.title}{item.archivedAt ? ' (archived)' : ''}</option>)}</select></Field>
          <Field label="Related task"><select value={editing.taskId ?? ''} onChange={(e) => setEditing({ ...editing, taskId: e.target.value || null })}><option value="">{editing.trigger === 'task-completed' ? 'Any completed task' : 'None'}</option>{data.tasks.filter((item) => !item.deletedAt || item.id === editing.taskId).map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></Field>
          <Field label="Related habit"><input maxLength={2000} value={editing.habit} onChange={(e) => setEditing({ ...editing, habit: e.target.value })} /></Field>
        </div>
        <div className="button-row"><Toggle label="Active" checked={editing.active} change={(active) => setEditing({ ...editing, active })} /><Toggle label="Offer a reminder" checked={editing.reminder} change={(reminder) => setEditing({ ...editing, reminder })} /></div>
        <ErrorText>{error}</ErrorText>
      </div><div className="dialog-footer"><Button type="submit">Save intention</Button></div></form>
    </Modal>}
  </section>
}
