import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Bell, Bot, Database, Download, HardDrive, Settings2, ShieldCheck } from 'lucide-react'
import { useWorkspace } from '../app/workspace'
import { Button, ErrorText, Field, Heading, Modal, PanelTitle } from '../components/ui'
import { PiSyncSettings } from '../components/PiSyncSettings'
import { defaultPreferences, emptyWorkspace, instant, iso, preferencesSchema, tones, type Preferences } from '../domain/model'
import { atLocal, localDay, localTime } from '../domain/calendar'
import { csv, download, exportWorkspace, importWorkspace } from '../services/database'
import { diagnosticsKey, emptyDiagnostics, optionalCoach, setSessionToken, useAiDiagnostics } from '../services/ai'
import { piAvailable } from '../services/piSync'
import { desktop, desktopStatus, quitDesktop, setQuickAdd, setTray, startup, systemNotifications, type DesktopStatus } from '../services/native'

const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const intensity = ['Relaxed', 'Supportive', 'Standard', 'Strict', 'Highly structured']

function Schedule({ prefs, set, compact = false }: { prefs: Preferences; set: (prefs: Preferences) => void; compact?: boolean }) {
  const schedule = prefs.schedule
  const update = (changes: Partial<Preferences['schedule']>) => set({ ...prefs, schedule: { ...schedule, ...changes } })
  return <div className="form-stack">
    <div className="form-grid">
      <Field label="Wake time"><input type="time" value={schedule.wake} required onChange={(event) => update({ wake: event.target.value })} /></Field>
      <Field label="Quiet hours start"><input type="time" value={schedule.sleep} required onChange={(event) => update({ sleep: event.target.value })} /></Field>
      <Field label="Check-in schedule"><select value={schedule.mode} onChange={(event) => update({ mode: event.target.value as Preferences['schedule']['mode'] })}><option value="interval">Repeating interval</option><option value="fixed">Specific times</option><option value="tasks">Only task-specific check-ins</option></select></Field>
      {schedule.mode === 'interval' && <Field label="Interval in minutes" hint="Use 30, 60, 120, or a custom interval."><input type="number" value={schedule.interval || ''} required min={15} max={720} onChange={(event) => update({ interval: Number(event.target.value) })} /></Field>}
      {schedule.mode === 'fixed' && <Field label="Check-in times" hint="Comma-separated, 24-hour time."><input defaultValue={schedule.times.join(', ')} onChange={(event) => update({ times: event.target.value.split(',').map((value) => value.trim()).filter(Boolean) })} placeholder="09:00, 14:00" /></Field>}
      <Field label="Planning time"><input type="time" required value={prefs.planning} onChange={(event) => set({ ...prefs, planning: event.target.value })} /></Field>
      {!compact && <Field label="Grace period in minutes"><input type="number" value={schedule.grace || ''} required min={5} max={720} onChange={(event) => update({ grace: Number(event.target.value) })} /></Field>}
    </div>
    {!compact && <>
      <fieldset className="choice-field"><legend>Scheduled weekdays</legend>{weekdays.map((label, index) => <label className="checkbox-row" key={label}><input type="checkbox" checked={schedule.weekdays.includes(index)} onChange={(event) => update({
        weekdays: event.target.checked ? [...schedule.weekdays, index] : schedule.weekdays.filter((day) => day !== index),
      })} /> {label}</label>)}</fieldset>
      <details className="settings-details"><summary>Custom waking hours by weekday</summary>
        {weekdays.map((label, index) => {
          const custom = schedule.overrides[index]
          return <div className="weekday-line" key={label}><label className="checkbox-row"><input type="checkbox" checked={Boolean(custom)} onChange={(event) => {
            const overrides = { ...schedule.overrides }
            if (event.target.checked) overrides[index] = { wake: schedule.wake, sleep: schedule.sleep }
            else delete overrides[index]
            update({ overrides })
          }} /> {label}</label>
            {custom && <><input type="time" aria-label={label + ' wake time'} value={custom.wake} required onChange={(event) => update({ overrides: { ...schedule.overrides, [index]: { ...custom, wake: event.target.value } } })} />
              <input type="time" aria-label={label + ' sleep time'} value={custom.sleep} required onChange={(event) => update({ overrides: { ...schedule.overrides, [index]: { ...custom, sleep: event.target.value } } })} /></>}
          </div>
        })}
      </details>
      <Field label="Pause new check-ins until"><input type="datetime-local" value={schedule.pauseUntil ?
        localDay(instant(schedule.pauseUntil), prefs.zone) + 'T' + localTime(instant(schedule.pauseUntil), prefs.zone) : ''}
        onChange={(event) => {
          const value = event.target.value
          update({ pauseUntil: value ? iso(atLocal(value.slice(0, 10), value.slice(11, 16), prefs.zone)) : null })
        }} /></Field>
    </>}
  </div>
}

function CoachFields({ prefs, set }: { prefs: Preferences; set: (prefs: Preferences) => void }) {
  return <div className="form-grid">
    <Field label="Coach tone"><select value={prefs.tone} onChange={(event) => set({ ...prefs, tone: event.target.value as Preferences['tone'] })}>{tones.map((entry) => <option key={entry}>{entry}</option>)}</select></Field>
    <Field label="Accountability intensity"><select value={prefs.intensity} onChange={(event) => set({ ...prefs, intensity: Number(event.target.value) })}>{intensity.map((entry, index) => <option key={entry} value={index + 1}>{index + 1} · {entry}</option>)}</select></Field>
  </div>
}

function Identity({ prefs, set, simple = false }: { prefs: Preferences; set: (prefs: Preferences) => void; simple?: boolean }) {
  return <div className="form-grid">
    <Field label="Display name"><input required maxLength={150} autoComplete="nickname" value={prefs.name} onChange={(event) => set({ ...prefs, name: event.target.value })} /></Field>
    {!simple && <Field label="Timezone" hint="Use an IANA timezone such as America/New_York."><input required list="common-zones" value={prefs.zone} onChange={(event) => set({ ...prefs, zone: event.target.value })} />
      <datalist id="common-zones">{['UTC', ...Intl.supportedValuesOf('timeZone')].map((zone) => <option key={zone} value={zone} />)}</datalist></Field>}
  </div>
}

export function Onboarding({ close }: { close: () => void }) {
  const { mutate } = useWorkspace()
  const [prefs, setPrefs] = useState(defaultPreferences)
  const [connect, setConnect] = useState(piAvailable)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  return <Modal title="Set up your workspace" close={close}><form className="dialog-body form-stack" onSubmit={async (event) => {
    event.preventDefault()
    const validated = preferencesSchema.safeParse(prefs)
    if (!validated.success) { setError(validated.error.issues[0].message); return }
    setSaving(true)
    const notifications = prefs.notifications && await systemNotifications.requestPermission().catch(() => false)
    if (await mutate((draft) => {
      draft.preferences = { ...validated.data, notifications, piSetup: connect ? 'new' : 'off' }
    })) close()
    else { setError(useWorkspace.getState().error); setSaving(false) }
  }}>
    {!piAvailable && <p>Create a local workspace. You can change these preferences in Settings.</p>}
    <Identity prefs={prefs} set={setPrefs} simple={piAvailable} />
    {piAvailable ? <>
      <label className="checkbox-row"><input type="checkbox" checked={connect} onChange={(event) => setConnect(event.target.checked)} /> Sync across my computers</label>
      <p className="muted">Lock It will find or create your workspace on HarshyPi when Tailscale is connected. Your work saves on this computer right away.</p>
      <details className="settings-details"><summary>Schedule and coaching options</summary><div className="onboarding-options form-stack">
        <Schedule prefs={prefs} set={setPrefs} compact />
        <CoachFields prefs={prefs} set={setPrefs} />
      </div></details>
    </> : <>
      <Schedule prefs={prefs} set={setPrefs} compact />
      <CoachFields prefs={prefs} set={setPrefs} />
    </>}
    {desktop && <label className="checkbox-row"><input type="checkbox" checked={prefs.notifications} onChange={(event) => setPrefs({ ...prefs, notifications: event.target.checked })} /> Enable desktop notifications</label>}
    <ErrorText>{error}</ErrorText><div className="button-row end"><Button type="submit" disabled={saving}>{saving ? 'Creating…' : connect ? 'Set up workspace' : 'Create local workspace'}</Button></div>
  </form></Modal>
}

export default function Settings() {
  const { data, mode, load, mutate } = useWorkspace()
  const { hash } = useLocation()
  useEffect(() => {
    if (hash === '#synchronization') document.getElementById('synchronization')?.scrollIntoView()
  }, [hash])
  const [prefs, setPrefs] = useState(() => structuredClone(data.preferences!))
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [auto, setAuto] = useState<boolean | null>(null)
  const [changingAuto, setChangingAuto] = useState(false)
  const [connection, setConnection] = useState('')
  const [models, setModels] = useState<string[]>([])
  const [native, setNative] = useState<DesktopStatus | null>(null)
  const [restoring, setRestoring] = useState<ReturnType<typeof importWorkspace> | null>(null)
  const [clearDemo, setClearDemo] = useState(false)
  const [busy, setBusy] = useState(false)
  const [zoneError, setZoneError] = useState(false)
  const [testBusy, setTestBusy] = useState(false)
  const request = useRef<AbortController | null>(null)
  const aiDiagnostic = useAiDiagnostics((state) => state.byConfig[diagnosticsKey(prefs.ai)] ?? emptyDiagnostics)
  useEffect(() => {
    void startup.get().then(setAuto).catch(() => undefined)
    if (desktop) void desktopStatus().then(setNative).catch(() => undefined)
    return () => request.current?.abort()
  }, [])
  const setAi = (change: Partial<Preferences['ai']>) => {
    request.current?.abort()
    setTestBusy(false)
    if (change.url !== undefined || change.provider !== undefined || change.localOnly !== undefined || change.model !== undefined) {
      if (change.model === undefined) setModels([])
      setConnection('')
    }
    setPrefs({ ...prefs, ai: { ...prefs.ai, ...change } })
  }

  async function save() {
    setError('')
    setNotice('')
    const clean = preferencesSchema.safeParse(prefs)
    if (!clean.success) { setError(clean.error.issues.map((issue) => issue.message).join(' ')); return }
    setBusy(true)
    try {
      if (mode === 'personal') {
        if (clean.data.notifications && !await systemNotifications.requestPermission()) {
          clean.data.notifications = false
          setNotice('Desktop notifications are disabled by the operating system.')
        }
      }
      if (await mutate((draft) => { draft.preferences = { ...clean.data, piSetup: draft.preferences?.piSetup ?? 'off' } })) {
        setPrefs(clean.data)
        if (mode === 'personal' && desktop) {
          await setTray(clean.data.tray)
          try { await setQuickAdd(clean.data.quickAdd) }
          finally { setNative(await desktopStatus()) }
        }
        setNotice((previous) => previous || 'Settings saved.')
      } else setError(useWorkspace.getState().error)
    } catch (err) { setError(typeof err === 'string' ? err : 'The desktop settings could not be updated.') }
    finally { setBusy(false) }
  }

  async function test() {
    request.current?.abort()
    const active = new AbortController()
    request.current = active
    setTestBusy(true); setConnection('Connecting…')
    try {
      const result = await optionalCoach(prefs).healthCheck(active.signal)
      if (active.signal.aborted) return
      setModels(result.models)
      setConnection(prefs.ai.model && !result.models.includes(prefs.ai.model)
        ? 'Connected. The chosen model is not installed on this server.' : 'Connected. ' + result.models.length + ' installed models.')
    } catch (err) {
      if (!active.signal.aborted) setConnection(err instanceof Error ? err.message : 'Connection failed. The built-in coach is available.')
    } finally { if (!active.signal.aborted) setTestBusy(false) }
  }

  function exportCsv(kind: 'tasks' | 'scores') {
    const rows = kind === 'tasks'
      ? [['Date', 'Title', 'Category', 'Status', 'Estimated minutes', 'Completed at'],
        ...data.tasks.filter((item) => !item.deletedAt).map((item) => [item.day, item.title, item.category, item.status, item.estimate, item.completedAt])]
      : [['Date', 'Score', 'Finalized at', 'Committed', 'Completed', 'Missed', 'Check-in penalty'],
        ...data.scores.map((item) => [item.day, item.value, item.finalAt, item.committed, item.completed, item.missed, item.penalty])]
    download('lock-it-' + kind + '.csv', csv(rows), 'text/csv;charset=utf-8')
  }

  return <>
    <Heading title="Settings" description="Customize your schedule, coaching, and local workspace." />
    <form className="settings-layout" onSubmit={(event) => { event.preventDefault(); void save() }}>
      <section className="panel padded-panel form-stack"><PanelTitle title="General" icon={<Settings2 size={17} />} />
        <Identity prefs={prefs} set={(value) => {
          try { new Intl.DateTimeFormat('en', { timeZone: value.zone }); setZoneError(false) } catch { setZoneError(true) }
          setPrefs(value)
        }} />
        <div className="form-grid">
          <Field label="Time format"><select value={prefs.timeFormat} onChange={(event) => setPrefs({ ...prefs, timeFormat: event.target.value as Preferences['timeFormat'] })}><option value="system">System default</option><option value="12h">12-hour</option><option value="24h">24-hour</option></select></Field>
          <Field label="Date format"><select value={prefs.dateFormat} onChange={(event) => setPrefs({ ...prefs, dateFormat: event.target.value as Preferences['dateFormat'] })}><option value="long">Long</option><option value="short">Short</option></select></Field>
        </div>
        <label className="checkbox-row"><input type="checkbox" checked={prefs.lowMotion} onChange={(event) => setPrefs({ ...prefs, lowMotion: event.target.checked })} /> Reduce motion</label>
        {desktop && mode === 'personal' && <>
          <label className="checkbox-row"><input type="checkbox" disabled={changingAuto || auto === null} checked={auto ?? false} onChange={(event) => {
            const next = event.target.checked
            setChangingAuto(true)
            void startup.set(next).then(() => setAuto(next)).catch(() => setError('Could not change the start-at-login setting.'))
              .finally(() => setChangingAuto(false))
          }} /> Start Lock It at login</label>
          <label className="checkbox-row"><input type="checkbox" checked={prefs.tray} onChange={(event) => setPrefs({ ...prefs, tray: event.target.checked })} /> Keep Lock It in the tray when minimized or closed</label>
          <label className="checkbox-row"><input type="checkbox" checked={prefs.quickAdd} onChange={(event) => setPrefs({ ...prefs, quickAdd: event.target.checked })} /> Global quick-add shortcut (Ctrl+Alt+Shift+L)</label>
        </>}
      </section>
      <section className="panel padded-panel form-stack"><PanelTitle title="Accountability" icon={<Bell size={17} />} />
        {!zoneError && <Schedule prefs={prefs} set={setPrefs} />}
        {zoneError && <p className="error-text">Enter a valid timezone to edit your schedule.</p>}
        <CoachFields prefs={prefs} set={setPrefs} />
        <div className="form-grid">
          <Field label="Points per unresolved check-in"><input type="number" min={0} max={100} value={prefs.penalty} onChange={(event) => setPrefs({ ...prefs, penalty: Number(event.target.value) })} /></Field>
          <Field label="Maximum daily deduction"><input type="number" min={0} max={100} value={prefs.penaltyCap} onChange={(event) => setPrefs({ ...prefs, penaltyCap: Number(event.target.value) })} /></Field>
        </div>
        <label className="checkbox-row"><input type="checkbox" checked={prefs.defaultScored} onChange={(event) => setPrefs({ ...prefs, defaultScored: event.target.checked })} /> Score new tasks by default</label>
        {desktop && <label className="checkbox-row"><input type="checkbox" checked={prefs.notifications} onChange={(event) => setPrefs({ ...prefs, notifications: event.target.checked })} /> Allow desktop notifications</label>}
        <p className="muted">Local scheduling resumes when Lock It opens. Keep the desktop app running for timely reminders. You can mark a rest day in the daily plan.</p>
      </section>
      <section className="panel padded-panel form-stack"><PanelTitle title="AI coach" icon={<Bot size={17} />} />
        <Field label="Coach provider"><select value={prefs.ai.provider} onChange={(event) => setAi({ provider: event.target.value as Preferences['ai']['provider'] })}><option value="rules">Built-in rules</option><option value="ollama">Ollama</option></select></Field>
        {prefs.ai.provider === 'ollama' && <>
          <Field label="Server URL"><input type="url" value={prefs.ai.url} required onChange={(event) => setAi({ url: event.target.value })} /></Field>
          <Field label="Model"><input list="ollama-models" value={prefs.ai.model} onChange={(event) => setAi({ model: event.target.value })} placeholder="Enter an installed model" /><datalist id="ollama-models">{models.map((model) => <option key={model} value={model} />)}</datalist></Field>
          <label className="checkbox-row"><input type="checkbox" checked={prefs.ai.localOnly} onChange={(event) => setAi({ localOnly: event.target.checked })} /> Send coaching inputs only to this device</label>
          {!prefs.ai.localOnly && <Field label="Remote access token" hint="Required for remote HTTPS. Stored for this app session."><input type="password" autoComplete="off" onChange={(event) => setSessionToken(event.target.value)} /></Field>}
          <div className="button-row"><Button tone="secondary" disabled={testBusy} onClick={() => void test()}>Test connection</Button>{testBusy && <Button tone="quiet" onClick={() => { request.current?.abort(); setTestBusy(false); setConnection('Connection test cancelled.') }}>Cancel test</Button>}</div>
          {connection && <p role="status">{connection}</p>}
        </>}
        <dl className="diagnostics-grid" aria-label="AI diagnostics">
          <div><dt>Provider</dt><dd>{prefs.ai.provider === 'rules' ? 'Built-in rules' : 'Ollama'}</dd></div>
          <div><dt>Model</dt><dd>{prefs.ai.provider === 'ollama' && prefs.ai.model ? prefs.ai.model : '—'}</dd></div>
          <div><dt>Connection</dt><dd>{prefs.ai.provider === 'rules' ? 'Runs locally' : ({
            idle: 'Untested', checking: 'Request in progress', ready: 'Ready', 'model-unavailable': 'Model missing or unset',
            offline: 'Server offline', timeout: 'Request timed out', 'invalid-response': 'Invalid reply', cancelled: 'Cancelled', unavailable: 'Unavailable',
          })[aiDiagnostic.status]}</dd></div>
          <div><dt>Last successful request</dt><dd>{prefs.ai.provider === 'ollama' && aiDiagnostic.lastSuccess ? new Date(aiDiagnostic.lastSuccess).toLocaleString() : '—'}</dd></div>
          <div><dt>Recent latency</dt><dd>{prefs.ai.provider === 'ollama' && aiDiagnostic.recentLatency.length ? aiDiagnostic.recentLatency.join(', ') + ' ms' : '—'}</dd></div>
          <div><dt>Rules fallback</dt><dd>{prefs.ai.provider === 'rules' || aiDiagnostic.fallback ? 'Active' : 'Available'}</dd></div>
        </dl>
        <label className="checkbox-row"><input type="checkbox" checked={prefs.ai.memory} onChange={(event) => setAi({ memory: event.target.checked })} /> Keep local coaching observations</label>
        <details className="settings-details"><summary>Review coach memory ({data.coachMemory.length})</summary>
          <div className="history-list">{data.coachMemory.toReversed().map((item) => <div key={item.id}><span>{item.kind}<small>{item.day}</small></span>
            <Button tone="quiet" aria-label={'Delete ' + item.kind + ' observation for ' + item.day}
              onClick={() => void mutate((draft) => { draft.coachMemory = draft.coachMemory.filter((entry) => entry.id !== item.id) })}>Delete</Button></div>)}</div>
          {!data.coachMemory.length && <p className="muted">No observations saved.</p>}
        </details>
        <p className="muted">Built-in coaching remains available offline and handles response validation when Ollama is unavailable.</p>
      </section>
      <PiSyncSettings />
      <section className="panel padded-panel form-stack"><PanelTitle title="Desktop diagnostics" icon={<HardDrive size={17} />} />
        <dl className="diagnostics-grid">
          <div><dt>Workspace storage</dt><dd>{desktop ? 'SQLite' : 'IndexedDB preview'}</dd></div>
          <div><dt>Version</dt><dd>{native?.version ?? '0.3.1'}</dd></div>
          <div><dt>Scheduler last saved</dt><dd>{data.schedulerObservedAt ? new Date(data.schedulerObservedAt).toLocaleString() : '—'}</dd></div>
          {desktop && <><div><dt>Tray behavior</dt><dd>{native?.tray ? 'Keep running in tray' : 'Close to quit'}</dd></div>
            <div><dt>System notification permission</dt><dd>{native?.notificationPermission === 'not-requested' ? 'No toast sent yet' : native?.notificationPermission ?? 'unavailable'}{native?.notificationError ? ' · ' + native.notificationError : ''}</dd></div>
            <div><dt>Quick-add shortcut</dt><dd>{native?.quickAddRegistered ? 'Registered' : 'Off or unavailable'}</dd></div></>}
        </dl>
        {desktop && <div className="button-row">
          <Button tone="secondary" onClick={() => void desktopStatus().then(setNative).catch(() => setError('Could not read desktop status.'))}>Refresh desktop status</Button>
          <Button tone="secondary" onClick={() => {
            void systemNotifications.notify('Lock It test notification', 'Select this notification to open Check-Ins.', '/check-ins')
              .then(async () => { setNotice('Test notification sent.'); setNative(await desktopStatus()) })
              .catch((err: unknown) => setError(typeof err === 'string' ? err : 'Windows did not accept the test notification.'))
          }}>Send test notification</Button>
          <Button tone="quiet" onClick={() => void quitDesktop()}>Quit Lock It</Button>
        </div>}
      </section>
      <section className="panel padded-panel form-stack"><PanelTitle title="Data and privacy" icon={<Database size={17} />} />
        <p className="muted"><ShieldCheck size={15} /> Export a backup before restoring another workspace. Backups contain private notes.</p>
        <div className="button-row"><Button tone="secondary" onClick={() => download('lock-it-backup.json', exportWorkspace(data), 'application/json')}><Download size={16} /> Export JSON backup</Button><Button tone="secondary" onClick={() => exportCsv('tasks')}>Export task CSV</Button><Button tone="secondary" onClick={() => exportCsv('scores')}>Export score CSV</Button></div>
        <Field label="Restore from a Lock It backup" hint={data.piSync ? 'Disconnect HarshyPi before restoring a workspace.' : undefined}><input type="file" accept=".json,application/json" disabled={Boolean(data.piSync)} onChange={async (event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (!file) return
          setError('')
          try {
            if (file.size > 25_000_000) throw new Error('This backup exceeds the 25 MB import limit.')
            setRestoring(importWorkspace(await file.text()))
          } catch { setError('Choose a valid Lock It backup under 25 MB.') }
        }} /></Field>
        <div className="button-row">{mode === 'demo' ? <><Button tone="secondary" onClick={() => void load('personal')}><HardDrive size={16} /> Open my workspace</Button><Button tone="quiet" onClick={() => setClearDemo(true)}>Clear demo data</Button></> : <Button tone="secondary" onClick={() => void load('demo')}>Explore demo</Button>}</div>
      </section>
      <div className="settings-save"><ErrorText>{error}</ErrorText>{notice && <span role="status">{notice}</span>}<Button type="submit" disabled={busy || zoneError}>{busy ? 'Saving…' : 'Save settings'}</Button></div>
    </form>
    {restoring && <Modal compact title="Replace this workspace?" close={() => setRestoring(null)}><div className="dialog-body form-stack"><p>Restore will replace the {mode} workspace with the selected backup. Export your current workspace first if you need a copy.</p>
      {(data.goalOutbox.length > 0 || data.sync.some((entry) => !entry.version)) && <p className="callout">This workspace has queued online changes. Sync them before replacing it if you need their delivery.</p>}
      <Button tone="secondary" onClick={() => download('lock-it-before-restore.json', exportWorkspace(data), 'application/json')}>Export current workspace</Button><div className="button-row end"><Button tone="quiet" onClick={() => setRestoring(null)}>Cancel</Button><Button tone="danger" onClick={() => {
      void mutate((draft) => Object.assign(draft, restoring), { remote: true }).then(async (ok) => {
        if (!ok) return
        if (restoring.preferences) setPrefs(restoring.preferences)
        setRestoring(null); setNotice('Backup restored.')
        if (mode === 'personal' && desktop) {
          await setTray(restoring.preferences?.tray ?? false).catch(() => undefined)
          await setQuickAdd(restoring.preferences?.quickAdd ?? false).catch(() => undefined)
          await desktopStatus().then(setNative).catch(() => undefined)
        }
      })
    }}>Replace workspace</Button></div></div></Modal>}
    {clearDemo && <Modal compact title="Clear demonstration data?" close={() => setClearDemo(false)}><div className="dialog-body form-stack"><p>Remove the sample tasks, journals, and scores from the demonstration workspace.</p><div className="button-row end"><Button tone="quiet" onClick={() => setClearDemo(false)}>Cancel</Button><Button tone="danger" onClick={() => void mutate((draft) => {
      Object.assign(draft, { ...emptyWorkspace(), preferences: draft.preferences })
    }).then((ok) => { if (ok) setClearDemo(false) })}>Clear demo data</Button></div></div></Modal>}
  </>
}
