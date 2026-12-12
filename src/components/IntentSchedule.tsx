import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useWorkspace } from '../app/workspace'
import { formatDay, localDay } from '../domain/calendar'
import { iso } from '../domain/model'
import { preferReminders } from '../domain/piSync'
import { activeIntentions, minute, quickReports, recordOpportunity, respondToCue, reviewTitles, triggerLabels } from '../domain/reinforcement'
import { failureGroups, reviewKinds, settingsSchema, type Intention, type Opportunity } from '../domain/reinforcementModel'
import { adjustmentFor } from '../domain/reinforcementReview'
import { desktop, openIntentPanel, systemNotifications, windowsDesktop } from '../services/native'
import { Toggle, weekdays } from './IntentEditors'
import { Button, Empty, ErrorText, Field, Modal, PanelTitle } from './ui'

export function Schedule() {
  const { data, mutate, mode } = useWorkspace()
  const saved = data.reinforcement.settings
  const [draft, setDraft] = useState(saved)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  async function save(event: FormEvent) {
    event.preventDefault()
    const parsed = settingsSchema.safeParse(draft)
    if (!parsed.success) { setError('Check the times and reminder limits.'); return }
    if (await mutate((work, now) => {
      const current = work.reinforcement.settings
      work.reinforcement.settings = { ...parsed.data, journey: current.journey, journeySkipped: current.journeySkipped,
        pausedUntil: current.pausedUntil, createdAt: draft.enabled && !current.enabled ? iso(now) : current.createdAt }
    })) { setError(''); setMessage('Reminder schedule saved.') }
  }
  async function setDesktop(on: boolean) {
    setError('')
    try {
      if (on && !await systemNotifications.requestPermission()) { setError('Allow Lock It notifications in your system settings first.'); return }
      await mutate((work, when) => {
        work.reinforcement.device.desktop = on
        if (on && work.piSync?.enabled && !work.piSync.preferredReminder) preferReminders(work, true, when)
      })
    } catch { setError('Desktop notification permission is currently unavailable.') }
  }
  const device = data.reinforcement.device
  return <div className="intent-grid">
    <section className="panel intent-panel"><PanelTitle title="Reminder schedule" />
      <form className="intent-form" onSubmit={save}>
        <Toggle label="Enable intention and review reminders" checked={draft.enabled} change={(enabled) => setDraft({ ...draft, enabled })} />
        <p className="muted">Times follow {data.preferences?.zone ?? 'your workspace timezone'}. Quiet hours with identical start and end are off.</p>
        <div className="intent-form-grid">{reviewKinds.map((kind) => <Field key={kind} label={reviewTitles[kind]}><input aria-label={reviewTitles[kind] + ' time'} type="time" required value={draft[kind]} onChange={(e) => setDraft({ ...draft, [kind]: e.target.value })} /></Field>)}
        <Field label="Weekly review day"><select value={draft.weeklyDay} onChange={(e) => setDraft({ ...draft, weeklyDay: +e.target.value })}>{weekdays.map((day, index) => <option key={day} value={index}>{day}</option>)}</select></Field></div>
        <fieldset className="intent-days"><legend>Reviews to remind me about</legend>{reviewKinds.map((kind) => <Toggle key={kind} label={reviewTitles[kind]} checked={draft.reviews.includes(kind)} change={(on) => setDraft({ ...draft, reviews: on ? [...draft.reviews, kind] : draft.reviews.filter((item) => item !== kind) })} />)}</fieldset>
        <div className="intent-form-grid">{([['quietFrom', 'Quiet hours start'], ['quietUntil', 'Quiet hours end']] as const).map(([key, label]) => <Field key={key} label={label}><input type="time" required value={draft[key]} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} /></Field>)}
          {([['limit', 'Reminders per day', 1, 12], ['cooldown', 'Cooldown in minutes', 0, 180], ['expiry', 'Expire after minutes', 5, 180]] as const).map(([key, label, min, max]) => <Field key={key} label={label}><input type="number" required min={min} max={max} value={draft[key]} onChange={(e) => setDraft({ ...draft, [key]: e.target.valueAsNumber })} /></Field>)}
        </div>
        {([['respectFocus', 'Pause cues during focus'], ['restDays', 'Allow cues on planned rest days'], ['varyWording', 'Alternate cue wording']] as const).map(([key, label]) => <Toggle key={key} label={label} checked={draft[key]} change={(on) => setDraft({ ...draft, [key]: on })} />)}
        <div className="button-row"><Button type="submit">Save schedule</Button></div>
        <output>{message}</output>
      </form>
    </section>
    <section className="panel intent-panel"><PanelTitle title="On this device" />
      <div className="intent-form">
        <Toggle label="Quiet mode" checked={device.quiet} change={(on) => void mutate((work) => { work.reinforcement.device.quiet = on })} />
        <div className="button-row"><Button tone="secondary" onClick={() => void mutate((work, now) => { work.reinforcement.settings.pausedUntil = iso(now + 60 * minute) })}>Pause for an hour</Button>
          <Button tone="quiet" disabled={!saved.pausedUntil} onClick={() => void mutate((work) => { work.reinforcement.settings.pausedUntil = null })}>Clear pause</Button></div>
        {desktop && mode === 'personal' ? <>
          <Toggle label="Windows desktop reminders" checked={device.desktop} change={(on) => void setDesktop(on)} />
          <Toggle label="Intentions shortcuts in the tray" checked={device.tray} change={(on) => void mutate((work) => { work.reinforcement.device.tray = on })} />
          {windowsDesktop && <><Toggle label="Allow local foreground app cues" checked={device.foreground} change={(on) => void mutate((work) => { work.reinforcement.device.foreground = on })} />
            <small className="muted">Lock It checks the active executable name for rules you selected. App names and cue delivery activity stay on this device.</small></>}
          <Button tone="secondary" onClick={() => void openIntentPanel().catch(() => setError('The compact reminder window could not open.'))}>Open compact reminder window</Button>
          <Link to="/settings">Manage Windows startup and background reminders</Link>
        </> : <p className="muted">Use the Windows desktop app with a personal workspace for system reminders and tray shortcuts.</p>}
        {data.piSync?.enabled && data.piSync.preferredReminder !== data.piSync.deviceId && <div className="intent-form">
          <p className="muted">Use this computer as the preferred device to receive Windows intention reminders here.</p>
          <div className="button-row"><Button tone="secondary" disabled={Boolean(data.piSync.outbox['coordination:coordination'] || data.piSync.conflicts['coordination:coordination'])}
            onClick={() => void mutate((work, when) => preferReminders(work, true, when))}>Prefer this reminder device</Button></div>
        </div>}
        <ErrorText>{error}</ErrorText>
      </div>
    </section>
  </div>
}

export function QuickPick({ report, close }: { report: (item: Intention) => void; close: () => void }) {
  const data = useWorkspace((state) => state.data)
  const choices = activeIntentions(data.reinforcement)
  return <Modal compact title="Quick intention check-in" close={close}><div className="dialog-body intent-form">
    {choices.length ? choices.map((item) => <Button tone="secondary" key={item.id} onClick={() => report(item)}>{item.action}</Button>) :
      <Empty title="Create an intention to check in"><Link to="/intentions?tab=intentions">Open intentions</Link></Empty>}
  </div></Modal>
}

export function IntentionReport({ row, close }: { row: Opportunity; close: () => void }) {
  const { data, now, mutate } = useWorkspace()
  const [result, setResult] = useState<keyof typeof quickReports | ''>('')
  const [execution, setExecution] = useState(row.execution)
  const [failure, setFailure] = useState(row.failure)
  const [notes, setNotes] = useState(row.notes)
  const [helpful, setHelpful] = useState(row.cueHelpful)
  const [delay, setDelay] = useState(row.initiationMinutes)
  const intention = data.reinforcement.intentions.find((item) => item.id === row.intentionId)
  const change = (action: Parameters<typeof respondToCue>[1]) => void mutate((work, when) => {
    const item = work.reinforcement.opportunities.find((entry) => entry.id === row.id)
    if (item) respondToCue(item, action, when)
  }).then((saved) => { if (saved && (action === 'snooze' || action === 'dismiss')) close() })
  async function save(event: FormEvent) {
    event.preventDefault()
    if (!result && row.status !== 'reported') return
    if (await mutate((work, when) => {
      const item = work.reinforcement.opportunities.find((entry) => entry.id === row.id)
      if (!item) return
      if (result) {
        recordOpportunity(item, result, when)
        if (result !== 'Not applicable' && (work.reinforcement.settings.restDays || !work.plans.some((plan) => plan.day === item.day && plan.kind === 'rest'))) item.eligible = true
      }
      if (result !== 'Not applicable') item.execution = execution
      Object.assign(item, { failure, notes: notes.trim(), cueHelpful: helpful, initiationMinutes: delay })
    })) close()
  }
  const adjustment = adjustmentFor(failure)
  return <Modal title={intention?.action ?? 'Intention check-in'} close={close}>
    <form onSubmit={save}><div className="dialog-body intent-form">
      <p className="muted">{formatDay(row.day)} · {row.source === 'review' || row.source === 'behavior' ? 'Check-in' : triggerLabels[row.source]}</p>
      {intention?.minimum && <p><strong>Minimum action</strong> {intention.minimum}</p>}
      {row.status === 'reported' && <p>Saved awareness: {row.awareness} · Execution: {row.execution}</p>}
      {row.status !== 'reported' && <div className="button-row">
        <Button tone="secondary" onClick={() => change('acknowledge')} disabled={Boolean(row.acknowledgedAt)}>Acknowledge</Button>
        <Button tone="secondary" onClick={() => change('start')} disabled={Boolean(row.startedAt)}>Start action</Button>
        <Button tone="quiet" disabled={row.source === 'manual' || Date.parse(row.expiresAt) <= now} onClick={() => change('snooze')}>Snooze 10 minutes</Button>
        <Button tone="quiet" onClick={() => change('dismiss')}>Dismiss cue</Button>
      </div>}
      <Field label="What happened?"><select value={result} onChange={(e) => {
        const value = e.target.value as typeof result
        setResult(value); setExecution(value ? quickReports[value][1] : row.execution)
      }}><option value="">{row.status === 'reported' ? 'Keep saved awareness' : 'Choose a quick response'}</option>{Object.keys(quickReports).map((label) => <option key={label}>{label}</option>)}</select></Field>
      <div className="intent-form-grid">
        <Field label="Execution result"><select disabled={result === 'Not applicable'} value={execution} onChange={(e) => setExecution(e.target.value as Opportunity['execution'])}><option value="unknown">Unknown</option><option value="completed">Completed</option><option value="partial">Minimum or partial action</option><option value="not-completed">Did not complete</option></select></Field>
        <Field label="What got in the way?"><select value={failure ?? ''} onChange={(e) => setFailure((e.target.value || null) as Opportunity['failure'])}><option value="">Leave blank</option>{Object.entries(failureGroups).map(([name, reasons]) => <optgroup key={name} label={name}>{reasons.map((reason) => <option key={reason}>{reason}</option>)}</optgroup>)}</select></Field>
        <Field label="Was the cue helpful?"><select value={helpful === null ? '' : String(helpful)} onChange={(e) => setHelpful(e.target.value ? e.target.value === 'true' : null)}><option value="">Unknown</option><option value="true">Yes</option><option value="false">No</option></select></Field>
        <Field label="Minutes to begin"><input type="number" min={0} max={1440} step="any" value={delay ?? ''} onChange={(e) => setDelay(e.target.value ? e.target.valueAsNumber : null)} /></Field>
      </div>
      <Field label="Private note"><textarea rows={2} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      {adjustment && <div className="intent-tip"><strong>One adjustment to try</strong><p>{adjustment}</p>
        {intention?.directiveId && <p>Related directive: {data.reinforcement.directives.find((item) => item.id === intention.directiveId)?.title}</p>}
        {intention?.minimum && <p>Try your minimum action: {intention.minimum}.</p>}
        <Link to="/intentions?tab=intentions">Review intention rules</Link></div>}
    </div><div className="dialog-footer"><Button tone="quiet" onClick={close}>Report later</Button><Button type="submit" disabled={!result && row.status !== 'reported'}>Save response</Button></div></form>
  </Modal>
}

export function todayInWorkspace(data: ReturnType<typeof useWorkspace.getState>['data'], now: number) {
  return localDay(now, data.preferences?.zone ?? 'UTC')
}
