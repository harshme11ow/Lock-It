import { useState } from 'react'
import { Cloud, RefreshCw } from 'lucide-react'
import { useWorkspace } from '../app/workspace'
import { changeSyncOptions, preferReminders, projectWorkspace, resolveSyncConflict, selectedScopes } from '../domain/piSync'
import { syncOptions, type SyncOptions } from '../domain/piState'
import { confirmEnrollment, defaultSyncUrl, disconnectPi, piAvailable, piSyncLabel, previewEnrollment,
  syncError, syncPiNow, testPiConnection, usePiConnection, type EnrollmentPreview } from '../services/piSync'
import { Button, ErrorText, Field, Modal, PanelTitle } from './ui'

const scopeLabels = {
  responses: 'Written check-in responses and recovery notes', chat: 'Coach chats and daily debriefs',
  memory: 'Coach memory', meal: 'Meals', hydration: 'Hydration', workout: 'Workouts', sleep: 'Sleep',
  wellness: 'Other wellness records', intentions: 'Intentions, directives, training, and private reviews',
} as const
const kindLabels = {
  profile: 'Profile and settings', coordination: 'Reminder device', tasks: 'Task', taskEvents: 'Task event',
  templates: 'Task template', plans: 'Daily plan', checks: 'Check-in', checkText: 'Check-in notes',
  checkChat: 'Coach conversation', taskNotes: 'Task completion notes', eventNotes: 'Task event notes',
  recoveryText: 'Recovery notes', responses: 'Check-in response', recovery: 'Recovery action',
  scoreEvents: 'Score event', scoreCorrections: 'Score correction', sessions: 'Focus session',
  coachMemory: 'Coach observation', debriefs: 'Daily debrief', wellness: 'Wellness entry', reinforcement: 'Intentions record',
}

export function PiSyncSettings() {
  const { data, mode, mutate } = useWorkspace()
  const state = data.piSync
  const connection = usePiConnection()
  const [url, setUrl] = useState(state?.url ?? defaultSyncUrl)
  const [token, setToken] = useState('')
  const [options, setOptions] = useState<SyncOptions>({ interval: state?.interval ?? 45, scopes: state?.scopes ?? [] })
  const [enabled, setEnabled] = useState(state?.enabled ?? true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<EnrollmentPreview | null>(null)
  const [conflict, setConflict] = useState<string | null>(null)
  const [disconnect, setDisconnect] = useState(false)
  const remote = conflict ? state?.conflicts[conflict] : undefined
  const local = conflict && remote ? projectWorkspace(data, [remote.scope]).get(conflict) : undefined
  const latest = connection.lastSuccess || (state?.lastSync && Date.parse(state.lastSync))
  const selected = state ? selectedScopes(state) : []

  async function run(action: () => Promise<void>) {
    setError(''); setNotice(''); setBusy(true)
    try { await action() } catch (err) { setError(syncError(err)) }
    finally { setBusy(false) }
  }

  async function persist(change: Parameters<typeof mutate>[0]) {
    if (!await mutate(change, { piRemote: true })) {
      throw new Error(useWorkspace.getState().error || 'Could not save synchronization settings.')
    }
  }

  if (mode !== 'personal') return null
  return <section id="synchronization" className="panel padded-panel form-stack">
    <PanelTitle title="Synchronization" icon={<Cloud size={17} />} />
    {!piAvailable ? <p className="muted">Connect the Windows desktop app to HarshyPi for private synchronization.</p>
      : data.syncAccount ? <p className="muted">This workspace uses Supabase task sync. Disconnect task sync in Friends to connect HarshyPi.</p>
      : <>
        <Field label="Server URL"><input type="url" value={state?.url ?? url} readOnly={Boolean(state)}
          onChange={(event) => { setUrl(event.target.value); setPreview(null) }} /></Field>
        {!state && <Field label="Device credential" hint="Use the credential issued for this computer on HarshyPi.">
          <input type="password" value={token} autoComplete="off" spellCheck={false}
            onChange={(event) => { setToken(event.target.value); setPreview(null) }} />
        </Field>}
        {state && <>
          <dl className="diagnostics-grid" aria-label="Synchronization diagnostics">
            <div><dt>Device name</dt><dd>{state.deviceName}</dd></div>
            <div><dt>Connection</dt><dd>{connection.phase === 'uploading' ? 'Uploading changes'
              : connection.phase === 'downloading' ? 'Downloading changes' : piSyncLabel(state, connection.phase)}</dd></div>
            <div><dt>Device identity</dt><dd className="sync-device-id">{state.deviceId}</dd></div>
            <div><dt>Last successful sync</dt><dd>{latest ? new Date(latest).toLocaleString() : '—'}</dd></div>
            <div><dt>Pending uploads</dt><dd>{Object.keys(state.outbox).length}</dd></div>
            <div><dt>Conflicts</dt><dd>{Object.keys(state.conflicts).length}</dd></div>
          </dl>
          {state.enabled && state.scopes.includes('intentions') && connection.intentionsAvailable === false &&
            <p className="muted">HarshyPi needs an update to receive Intentions. These records stay on this computer while core synchronization continues.</p>}
          <label className="checkbox-row"><input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} /> Enable synchronization</label>
          <label className="checkbox-row"><input type="checkbox" checked={state.preferredReminder === state.deviceId}
            disabled={busy || Boolean(state.outbox['coordination:coordination'] || state.conflicts['coordination:coordination'])}
            onChange={(event) => { const preferred = event.target.checked; void run(() => persist((draft, now) => preferReminders(draft, preferred, now))) }} />
            Prefer this device for connected desktop reminders
          </label>
          {state.preferredReminder && state.preferredReminder !== state.deviceId && <small className="muted">Preferred device {state.preferredReminder}</small>}
        </>}
        <Field label="Sync interval (seconds)" hint="Lock It checks less often in the background.">
          <input type="number" min={30} max={900} value={options.interval}
            onChange={(event) => setOptions({ ...options, interval: Number(event.target.value) })} />
        </Field>
        <fieldset className="form-stack sync-private">
          <legend>Include private records</legend>
          {Object.entries(scopeLabels).map(([key, label]) => {
            const scope = key as SyncOptions['scopes'][number]
            return <label className="checkbox-row" key={scope}>
              <input type="checkbox" checked={options.scopes.includes(scope)}
                onChange={(event) => setOptions({ ...options, scopes: event.target.checked
                  ? [...options.scopes, scope] : options.scopes.filter((item) => item !== scope) })} /> {label}
            </label>
          })}
        </fieldset>
        <div className="button-row">
          <Button tone="secondary" disabled={busy || (!state && !token)} onClick={() => void run(async () => {
            const identity = await testPiConnection(state?.url ?? url, state ? undefined : token.trim())
            if (state && (identity.serverId !== state.serverId || identity.deviceId !== state.deviceId)) {
              throw new Error('The server or device identity changed.')
            }
            setNotice('Connected as ' + identity.deviceName + '.')
          })}>Test connection</Button>
          {state ? <>
            <Button disabled={busy} onClick={() => void run(async () => {
              const clean = syncOptions.safeParse(options)
              if (!clean.success) throw new Error('Choose a sync interval between 30 and 900 seconds.')
              await persist((draft, now) => changeSyncOptions(draft, clean.data, enabled, now))
              setNotice('Synchronization settings saved.')
            })}>Save sync settings</Button>
            <Button tone="secondary" disabled={!state.enabled || connection.phase === 'uploading' || connection.phase === 'downloading'}
              onClick={() => void syncPiNow()}><RefreshCw size={16} /> Sync now</Button>
            <Button tone="quiet" disabled={busy} onClick={() => setDisconnect(true)}>Disconnect device</Button>
          </> : <Button disabled={busy || !token} onClick={() => void run(async () => {
            const clean = syncOptions.safeParse(options)
            if (!clean.success) throw new Error('Choose a sync interval between 30 and 900 seconds.')
            setPreview(await previewEnrollment(url, token.trim(), clean.data))
          })}>Preview merge</Button>}
        </div>
        {notice && <p role="status">{notice}</p>}
        <ErrorText>{error || (state?.enabled ? connection.error : '')}</ErrorText>
        {state && Object.entries(state.conflicts).filter(([, item]) => selected.includes(item.scope)).map(([key, item]) =>
          <div className="sync-conflict" key={key}><span>{kindLabels[item.kind]}
            {item.kind === 'plans' ? ' · ' + item.entity : ''}</span><Button tone="secondary" onClick={() => { setError(''); setConflict(key) }}>Review conflict</Button></div>)}
      </>}
    {preview && <Modal title="Review synchronization merge" close={() => { if (!busy) setPreview(null) }}>
      <div className="dialog-body form-stack">
        <p>Connect {preview.identity.deviceName} to HarshyPi. Lock It will first save a local SQLite backup. Records with matching IDs and different values will wait for your review.</p>
        <dl className="diagnostics-grid">
          <div><dt>Upload</dt><dd>{preview.counts.uploads}</dd></div><div><dt>Download</dt><dd>{preview.counts.downloads}</dd></div>
          <div><dt>Already match</dt><dd>{preview.counts.matches}</dd></div><div><dt>Conflicts</dt><dd>{preview.counts.conflicts}</dd></div>
        </dl>
        {preview.options.scopes.includes('intentions') && !preview.identity.intentions &&
          <p className="muted">Core synchronization can start now. Intentions will sync after the HarshyPi service is updated.</p>}
        {preview.counts.recurringDuplicates > 0 && <ErrorText>{preview.counts.recurringDuplicates} recurring dates have different task IDs on the server. Resolve those duplicates before enrolling.</ErrorText>}
        <ErrorText>{error}</ErrorText>
        <div className="button-row end"><Button tone="quiet" disabled={busy} onClick={() => setPreview(null)}>Cancel</Button>
          <Button disabled={busy || preview.counts.recurringDuplicates > 0} onClick={() => void run(async () => {
            await confirmEnrollment(preview, token.trim())
            setToken(''); setPreview(null); setNotice('Device enrolled.')
          })}>{busy ? 'Connecting…' : 'Back up and connect'}</Button></div>
      </div>
    </Modal>}
    {remote && conflict && <Modal title={'Resolve ' + kindLabels[remote.kind].toLowerCase() + ' conflict'} close={() => setConflict(null)}>
      <div className="dialog-body form-stack">
        <div className="sync-comparison">
          <div><h3>This device</h3><pre>{local?.payload ? JSON.stringify(local.payload, null, 2) : 'Deleted'}</pre></div>
          <div><h3>HarshyPi</h3><pre>{remote.payload ? JSON.stringify(remote.payload, null, 2) : 'Deleted'}</pre></div>
        </div>
        {remote.kind === 'plans' && <p>Your choice sets the canonical plan for this date. HarshyPi retains the previous revision in its change history.</p>}
        <ErrorText>{error}</ErrorText>
        <div className="button-row end">
          <Button tone="secondary" disabled={busy} onClick={() => void run(async () => {
            await persist((draft, now) => resolveSyncConflict(draft, conflict, 'server', now)); setConflict(null)
          })}>Keep server version</Button>
          {local?.payload && ['tasks', 'templates', 'wellness'].includes(remote.kind) && <Button tone="secondary" disabled={busy}
            onClick={() => void run(async () => {
              await persist((draft, now) => resolveSyncConflict(draft, conflict, 'both', now)); setConflict(null)
            })}>Keep both</Button>}
          <Button disabled={busy} onClick={() => void run(async () => {
            await persist((draft, now) => resolveSyncConflict(draft, conflict, 'local', now)); setConflict(null)
          })}>Keep local version</Button>
        </div>
      </div>
    </Modal>}
    {disconnect && <Modal title="Disconnect this device?" close={() => { if (!busy) setDisconnect(false) }} compact>
      <div className="dialog-body form-stack">
        <p>Lock It will save a local SQLite backup, including queued changes and conflicts. The workspace will stay usable locally. Revoke the device on HarshyPi to retire its credential.</p>
        <ErrorText>{error}</ErrorText>
        <div className="button-row end"><Button tone="quiet" disabled={busy} onClick={() => setDisconnect(false)}>Cancel</Button>
          <Button tone="danger" disabled={busy} onClick={() => void run(async () => {
            await disconnectPi(); setDisconnect(false); setNotice('Device disconnected.')
          })}>Back up and disconnect</Button></div>
      </div>
    </Modal>}
  </section>
}
