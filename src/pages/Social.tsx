import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, CloudOff, Copy, Flag, Globe2, ShieldCheck, Target, UserPlus, UsersRound } from 'lucide-react'
import { useWorkspace } from '../app/workspace'
import { Button, Empty, ErrorText, Field, Heading, Modal, PanelTitle } from '../components/ui'
import { atLocal, formatDay, formatTime, localDay, localTime } from '../domain/calendar'
import { instant, iso, newId, type Preferences } from '../domain/model'
import { authenticate, goalTypes, onlineConfigured, refreshOnline, searchSchema, signOut, social, taskSync, useOnline, type Friend, type Goal, type SocialSnapshot } from '../services/social'
import { z } from 'zod'

const permissionLabels = {
  score: 'Share daily score', count: 'Share completion count', goal: 'Share goal progress', activity: 'Share activity freshness',
  partner: 'Accountability partner', intervene: 'Enable mutual accountability alerts', muted: 'Mute notifications from this friend',
} as const

function localTimestamp(value: string, zone: string) {
  return iso(atLocal(value.slice(0, 10), value.slice(11, 16), zone))
}

function GoalForm({ prefs, friends, close, run }: { prefs: Preferences; friends: Friend[]; close: () => void; run: (action: () => Promise<unknown>) => Promise<boolean> }) {
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [criteria, setCriteria] = useState('')
  const [kind, setKind] = useState<typeof goalTypes[number]>('Collaborative')
  const [start, setStart] = useState(() => localDay(Date.now(), prefs.zone) + 'T' + localTime(Date.now(), prefs.zone))
  const [due, setDue] = useState('')
  const [repeat, setRepeat] = useState('none')
  const [participants, setParticipants] = useState<string[]>([])
  return <Modal title="Create a shared goal" close={close}><form className="dialog-body form-stack" onSubmit={(event) => {
    event.preventDefault()
    void run(() => social.request('lock_create_goal', {
      title_value: title, description_value: description, criteria_value: criteria, kind_value: kind,
      starts_value: localTimestamp(start, prefs.zone), deadline_value: localTimestamp(due, prefs.zone),
      zone_value: prefs.zone, repeats_value: repeat, invitees: participants,
    })).then((ok) => { if (ok) close() })
  }}>
    <Field label="Title"><input required maxLength={150} value={title} onChange={(event) => setTitle(event.target.value)} /></Field>
    <Field label="Description"><textarea rows={2} maxLength={1000} value={description} onChange={(event) => setDescription(event.target.value)} /></Field>
    <Field label="Completion criteria"><textarea required rows={2} maxLength={1000} value={criteria} onChange={(event) => setCriteria(event.target.value)} /></Field>
    <div className="form-grid"><Field label="Goal type"><select value={kind} onChange={(event) => setKind(event.target.value as typeof kind)}>{goalTypes.map((type) => <option key={type}>{type}</option>)}</select></Field>
      <Field label="Recurrence"><select value={repeat} onChange={(event) => setRepeat(event.target.value)}><option value="none">One time</option><option value="daily">Daily</option><option value="weekly">Weekly</option></select></Field>
      <Field label="Starts"><input type="datetime-local" required value={start} onChange={(event) => setStart(event.target.value)} /></Field>
      <Field label="Deadline"><input type="datetime-local" required min={start} value={due} onChange={(event) => setDue(event.target.value)} /></Field></div>
    <fieldset className="choice-field"><legend>Invite accepted friends</legend>{friends.map((friend) => <label className="checkbox-row" key={friend.id}><input type="checkbox" checked={participants.includes(friend.id)} onChange={(event) => {
      setParticipants((list) => event.target.checked ? [...list, friend.id] : list.filter((id) => id !== friend.id))
    }} /> {friend.name}</label>)}</fieldset>
    <p className="muted">Choose goals without weight-loss, food-restriction, or excessive-exercise competitions.</p>
    <div className="button-row end"><Button type="submit" disabled={!participants.length}>Create and invite</Button></div>
  </form></Modal>
}

function GoalDetail({ goal, prefs, close, account }: { goal: Goal; prefs: Preferences; close: () => void; account: string }) {
  const { data, mutate } = useWorkspace()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [reported, setReported] = useState(() => localDay(Date.now(), prefs.zone) + 'T' + localTime(Date.now(), prefs.zone))
  const pending = data.goalOutbox.filter((item) => item.goalId === goal.id && item.account === account)
  const reports = goal.reports.toSorted((a, b) => a.period.localeCompare(b.period) || instant(a.received_at) - instant(b.received_at))
  const time = (value: string) => formatDay(localDay(instant(value), prefs.zone)) + ' · ' + formatTime(instant(value), prefs)
  return <Modal title={goal.title} close={close}><div className="dialog-body form-stack">
    <p>{goal.kind} · {time(goal.starts)} – {time(goal.deadline)} · {goal.zone}</p>
    {goal.description && <p>{goal.description}</p>}
    <p className="callout"><strong>Completion criteria</strong> · {goal.criteria}</p>
    <div className="history-list">{goal.participants.map((entry) => <div key={entry.id}><UsersRound size={16} /><span>{entry.name}</span><small>{entry.accepted ? 'Accepted' : 'Invited'}</small></div>)}</div>
    <div className="history-list">{reports.map((entry) => {
      const period = reports.filter((item) => item.period === entry.period)
      const rank = period.findIndex((item) => instant(item.received_at) === instant(entry.received_at)) + 1
      const delayed = instant(entry.received_at) - instant(entry.reported_at) >= 5 * 60_000
      return <div key={entry.member + entry.period}><Flag size={16} /><span><strong>{goal.kind === 'First to finish' ? '#' + rank + ' · ' : ''}{goal.participants.find((item) => item.id === entry.member)?.name ?? 'Participant'}</strong>
        <small>{entry.period} · Reported {time(entry.reported_at)} · Received {time(entry.received_at)}{delayed ? ' · Delayed submission' : ''}</small></span>
        <b>{Math.max(0, Math.floor((instant(entry.received_at) - instant(goal.starts)) / 60_000))}m elapsed</b></div>
    })}</div>
    <p className="muted">Completion times are self-reported. First-to-finish rankings use server receipt times. Reports shown depend on each participant’s sharing permissions.</p>
    {pending.map((entry) => <div className="callout" key={entry.id}>{entry.error || 'Completion saved locally and queued for upload.'} {entry.error && <button type="button" className="text-action" onClick={() => void mutate((draft) => { draft.goalOutbox = draft.goalOutbox.filter((item) => item.id !== entry.id) }, { remote: true })}>Dismiss failed report</button>}</div>)}
    {goal.accepted && !pending.some((entry) => !entry.error) && (!reports.some((entry) => entry.member === account) || goal.repeats !== 'none') &&
      <form className="form-stack" onSubmit={(event) => {
        event.preventDefault(); setError(''); setBusy(true)
        const timestamp = localTimestamp(reported, prefs.zone)
        const submitted = instant(timestamp)
        if (submitted < Math.floor(instant(goal.starts) / 60_000) * 60_000 || submitted > Date.now() + 120_000 || submitted > instant(goal.deadline)) {
          setError('Choose a completion time within the goal’s dates.'); setBusy(false); return
        }
        const reportAt = iso(Math.max(submitted, instant(goal.starts)))
        void mutate((draft) => {
          draft.goalOutbox.push({ id: newId(), goalId: goal.id, account, reported: reportAt, error: '' })
        }, { remote: true }).then(async (ok) => {
          if (ok) await refreshOnline(account)
          else setError(useWorkspace.getState().error)
          setBusy(false)
        })
      }}><Field label="Self-reported completion time"><input type="datetime-local" value={reported} required onChange={(event) => setReported(event.target.value)} /></Field>
        <div className="button-row end"><Button type="submit" disabled={busy}>Report completion</Button></div></form>}
    <ErrorText>{error}</ErrorText>
  </div></Modal>
}

function AlertForm({ profile, run, close }: { profile: NonNullable<SocialSnapshot['profile']>; run: (action: () => Promise<unknown>) => Promise<boolean>; close: () => void }) {
  const [enabled, setEnabled] = useState(profile.alerts_enabled)
  const [threshold, setThreshold] = useState(profile.alert_threshold)
  const [earliest, setEarliest] = useState(profile.alert_after.slice(0, 5))
  const [quietStart, setQuietStart] = useState(profile.quiet_start.slice(0, 5))
  const [quietEnd, setQuietEnd] = useState(profile.quiet_end.slice(0, 5))
  return <Modal compact title="Accountability alerts" close={close}><form className="dialog-body form-stack" onSubmit={(event) => {
    event.preventDefault()
    void run(() => social.request('lock_alert_settings', {
      enabled, threshold, earliest, quiet_from: quietStart, quiet_to: quietEnd,
    })).then((ok) => { if (ok) close() })
  }}>
    <label className="checkbox-row"><input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} /> Allow alerts to consenting accountability partners</label>
    <Field label="Minimum overdue commitments"><input type="number" min={1} max={30} value={threshold} required onChange={(event) => setThreshold(Number(event.target.value))} /></Field>
    <Field label="Earliest alert time"><input type="time" required value={earliest} onChange={(event) => setEarliest(event.target.value)} /></Field>
    <div className="form-grid"><Field label="Quiet hours start"><input type="time" required value={quietStart} onChange={(event) => setQuietStart(event.target.value)} /></Field><Field label="Quiet hours end"><input type="time" required value={quietEnd} onChange={(event) => setQuietEnd(event.target.value)} /></Field></div>
    <p className="muted">Partners must enable alerts for each other. Alerts use current shared data and skip rest days.</p>
    <div className="button-row end"><Button type="submit">Save alert settings</Button></div>
  </form></Modal>
}

export default function Social({ view }: { view: 'friends' | 'goals' }) {
  const { data, mode, mutate } = useWorkspace()
  const { session, snapshot, phase, error: onlineError } = useOnline()
  const account = session?.user.id
  const profile = snapshot?.profile
  const prefs = data.preferences!
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [register, setRegister] = useState(false)
  const [username, setUsername] = useState('')
  const [display, setDisplay] = useState(prefs.name)
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<z.infer<typeof searchSchema> | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [settingFriend, setSettingFriend] = useState<string | null>(null)
  const [alertSettings, setAlertSettings] = useState(false)
  const [showCreate, setShowCreate] = useState(false)
  const [goalId, setGoalId] = useState<string | null>(null)
  const [goalHistory, setGoalHistory] = useState(false)
  const [deleteAccount, setDeleteAccount] = useState(false)
  const [deleteText, setDeleteText] = useState('')
  const friends = snapshot?.friends ?? []
  const accepted = friends.filter((entry) => entry.state === 'accepted')
  const selected = friends.find((entry) => entry.id === settingFriend)
  const goal = snapshot?.goals.find((entry) => entry.id === goalId)

  async function run(action: () => Promise<unknown>) {
    setError(''); setNotice(''); setBusy(true)
    try { await action(); if (account) await refreshOnline(account); return true }
    catch (err) { setError(err instanceof Error ? err.message : 'The operation could not be completed.'); return false }
    finally { setBusy(false) }
  }
  async function friendAction(id: string, operation: string) { return run(() => social.request('lock_friend', { target_id: id, operation })) }

  async function enableSync() {
    if (!account) return
    await run(async () => {
      const saved = await mutate((draft, now) => {
        if (draft.piSync) throw new Error('Disconnect HarshyPi in Settings before enabling Supabase task sync.')
        if (draft.sync.some((item) => item.account !== account) || draft.syncAccount && draft.syncAccount !== account) throw new Error('This workspace was connected to a different account. Restore a local export into a separate workspace before linking it.')
        draft.syncAccount = account
        for (const record of draft.tasks) {
          const last = draft.sync.findLast((event) => event.recordId === record.id && event.account === account)
          if (last && JSON.stringify(last.record) === JSON.stringify(record)) continue
          draft.sync.push({ id: newId(), account, recordId: record.id, at: iso(now), version: 0, base: last ? last.version || last.base + 1 : 0, record })
        }
      }, { remote: true })
      if (!saved) throw new Error(useWorkspace.getState().error)
    })
  }

  return <>
    <Heading title={view === 'friends' ? 'Friends' : 'Shared Goals'} description={view === 'friends' ? 'Choose who can see your progress and support your commitments.' : 'Work toward shared commitments with people you know.'}>
      {view === 'goals' && profile && accepted.length > 0 && <Button onClick={() => setShowCreate(true)}><Target size={17} /> Create goal</Button>}
      {profile && <span className={'pill ' + (phase === 'connected' ? 'pill-blue' : 'pill-muted')}><span className="mini-dot" /> {phase === 'connected' ? 'Connected' : phase === 'connecting' ? 'Connecting' : 'Offline or unavailable'}</span>}
    </Heading>
    <ErrorText>{error || onlineError}</ErrorText>{notice && <p className="callout" role="status">{notice}</p>}
    {(mode === 'demo' || !onlineConfigured) ? <section className="panel padded-panel"><Empty title={mode === 'demo' ? 'Online features are disabled in demo mode' : 'Online workspace unavailable'} icon={<CloudOff size={21} />}>
      {mode === 'demo' ? 'Open your local workspace to connect a configured account.' : 'Configure a Supabase backend to use accounts, friends, shared goals, and task sync.'}
    </Empty></section> : !account ? <section className="panel padded-panel social-auth"><PanelTitle title={register ? 'Create an online account' : 'Sign in to Lock It'} icon={<Globe2 size={17} />} />
      <form className="form-stack" onSubmit={(event) => {
        event.preventDefault(); void run(async () => {
          const active = await authenticate(email, password, register)
          setPassword('')
          if (!active) setNotice('Check your email for the account confirmation link, then sign in.')
        })
      }}><Field label="Email"><input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} /></Field>
        <Field label="Password"><input type="password" autoComplete={register ? 'new-password' : 'current-password'} minLength={8} required value={password} onChange={(event) => setPassword(event.target.value)} /></Field>
        <div className="button-row"><Button type="submit" disabled={busy}>{register ? 'Create account' : 'Sign in'}</Button><Button tone="quiet" onClick={() => setRegister(!register)}>{register ? 'I already have an account' : 'Create an account'}</Button></div>
      </form></section> : !snapshot ? <section className="panel padded-panel"><Empty title={phase === 'connecting' ? 'Loading online workspace…' : 'Could not load online workspace'} icon={<CloudOff size={21} />}><Button tone="secondary" onClick={() => void refreshOnline(account)}>Refresh</Button><Button tone="quiet" onClick={() => void run(signOut)}>Sign out</Button></Empty></section>
      : !profile ? <section className="panel padded-panel social-auth"><PanelTitle title="Create your online profile" icon={<ShieldCheck size={17} />} /><form className="form-stack" onSubmit={(event) => {
        event.preventDefault(); void run(() => social.request('lock_profile', { handle: username, name: display, timezone_name: prefs.zone }))
      }}><Field label="Username" hint="3–28 lowercase letters, digits or underscores."><input required pattern="[a-z0-9_]{3,28}" value={username} onChange={(event) => setUsername(event.target.value)} /></Field><Field label="Display name"><input required maxLength={80} value={display} onChange={(event) => setDisplay(event.target.value)} /></Field>
        <div className="button-row"><Button type="submit" disabled={busy}>Create profile</Button><Button tone="quiet" onClick={() => void run(signOut)}>Sign out</Button></div></form></section>
      : view === 'friends' ? <div className="content-grid">
        <section className="panel padded-panel form-stack"><PanelTitle title="Friends and activity" icon={<UsersRound size={18} />} />
          <form className="inline-form" onSubmit={(event) => {
            event.preventDefault(); void run(async () => setFound(await social.request('lock_find', { query }, searchSchema)))
          }}><input aria-label="Username or invite code" placeholder="Username or invite code" required value={query} onChange={(event) => setQuery(event.target.value)} /><Button type="submit" tone="secondary" disabled={busy}>Find friend</Button></form>
          {found && (found.length ? <div className="history-list">{found.map((entry) => <div key={entry.user_id}><UserPlus size={17} /><span><strong>{entry.display_name}</strong><small>@{entry.username}</small></span><Button tone="secondary" disabled={busy || friends.some((item) => item.id === entry.user_id)} onClick={() => void friendAction(entry.user_id, 'request')}>Send request</Button></div>)}</div> : <p className="muted">No matching account found.</p>)}
          {!friends.length && <Empty title="No friends yet" icon={<UsersRound size={20} />}>Search for a username or invite code.</Empty>}
          <div className="social-list">{friends.map((entry) => {
            const age = entry.updated_at ? Math.max(0, Math.floor((Date.now() - instant(entry.updated_at)) / 60_000)) : null
            return <article key={entry.id}><h3>{entry.name}</h3><p className="muted">@{entry.username} · {entry.state === 'accepted' ? age === null ? 'Activity unavailable' : phase !== 'connected' ? 'Cached activity' : age > 15 ? 'Stale · ' + age + ' min ago' : 'Updated ' + age + ' min ago' : entry.state === 'incoming' ? 'Friend request received' : 'Friend request sent'}</p>
              {(entry.score !== null || entry.total !== null) && <p className="social-score">{entry.score === null ? '' : Math.round(entry.score) + '% · '}{entry.total === null ? 'Shared score' : entry.done + ' / ' + entry.total + ' commitments complete'}</p>}
              <div className="button-row">
                {entry.state === 'incoming' && <><Button onClick={() => void friendAction(entry.id, 'accept')}>Accept</Button><Button tone="secondary" onClick={() => void friendAction(entry.id, 'decline')}>Decline</Button></>}
                {entry.state === 'accepted' && <><Button tone="secondary" onClick={() => setSettingFriend(entry.id)}>Permissions</Button>
                  {entry.permissions.partner && entry.permissions.intervene && <Button tone="secondary" onClick={() => void run(() => social.request('lock_nudge', { target_id: entry.id })).then((ok) => { if (ok) setNotice('Supportive nudge sent.') })}>Send nudge</Button>}</>}
                {entry.state !== 'incoming' && <Button tone="quiet" onClick={() => void friendAction(entry.id, 'remove')}>{entry.state === 'accepted' ? 'Remove friend' : 'Cancel request'}</Button>}
                <Button tone="quiet" onClick={() => void friendAction(entry.id, 'block')}>Block</Button>
              </div></article>
          })}</div>
          {snapshot.blocked.length > 0 && <div className="history-list">{snapshot.blocked.map((entry) => <div key={entry.id}><span>{entry.name} · Blocked</span><Button tone="secondary" onClick={() => void friendAction(entry.id, 'unblock')}>Unblock</Button></div>)}</div>}
        </section>
        <section className="panel padded-panel form-stack"><PanelTitle title="Online account" icon={<ShieldCheck size={17} />} />
          <p className="muted">@{profile.username} · Invite code</p><div className="inline-form"><code className="invite-code">{profile.invite_code}</code><button type="button" className="icon-button" aria-label="Copy invite code" onClick={() => void navigator.clipboard.writeText(profile.invite_code).then(() => setNotice('Invite code copied.')).catch(() => setNotice('Select the code to copy it.'))}><Copy size={17} /></button></div>
          <div className="button-row"><Button tone="secondary" onClick={() => setAlertSettings(true)}>Accountability alerts</Button><Button tone="quiet" onClick={() => void run(signOut)}>Sign out</Button></div>
          <p className="muted">Task sync uploads task titles, descriptions, and completion notes to your own account. Friend sharing is controlled separately.</p>
          {data.syncAccount === account ? <div className="button-row"><Button tone="secondary" onClick={() => void run(async () => {
            await mutate((draft) => { draft.syncAccount = null }, { remote: true })
          })}>Pause task sync</Button><span className="pill pill-muted">{data.sync.filter((entry) => !entry.version && entry.account === account).length} pending</span></div>
            : <Button tone="secondary" onClick={() => void enableSync()}>Enable task sync</Button>}
          {data.conflicts.filter((entry) => entry.account === account).map((entry) => <article className="callout form-stack" key={entry.recordId}>
            <strong>Task conflict</strong><p>On this device: {data.tasks.find((item) => item.id === entry.recordId)?.title ?? 'Unavailable'}</p><p>Remote: {entry.remote.title}</p>
            <div className="button-row">{(['local', 'remote', 'both'] as const).map((strategy) => <Button key={strategy} tone="secondary" onClick={() => void run(() => taskSync.resolve(entry.recordId, strategy))}>{strategy === 'both' ? 'Keep both' : 'Keep ' + strategy}</Button>)}</div>
          </article>)}
          <Button tone="danger" onClick={() => setDeleteAccount(true)}>Delete online account</Button>
        </section>
      </div> : <section className="panel padded-panel">
        <PanelTitle title={goalHistory ? 'Goal history' : 'Active goals and invitations'} icon={<Target size={17} />}><div className="segment"><button aria-pressed={!goalHistory} onClick={() => setGoalHistory(false)}>Active</button><button aria-pressed={goalHistory} onClick={() => setGoalHistory(true)}>History</button></div></PanelTitle>
        <div className="social-list">{snapshot.goals.filter((entry) => goalHistory === (instant(entry.deadline) < Date.now())).map((entry) => <article key={entry.id}>
          <h3>{entry.title}</h3><p className="muted">{entry.kind} · Due {formatDay(localDay(instant(entry.deadline), prefs.zone))} · {entry.accepted ? entry.reports.length + ' visible reports' : 'Invitation pending'}</p>
          <div className="button-row"><Button tone="secondary" onClick={() => setGoalId(entry.id)}>Details <ArrowRight size={14} /></Button>
            {!entry.accepted && <><Button onClick={() => void run(() => social.request('lock_goal_invite', { goal_key: entry.id, accept: true }))}>Accept</Button>
              <Button tone="quiet" onClick={() => void run(() => social.request('lock_goal_invite', { goal_key: entry.id, accept: false }))}>Decline</Button></>}
          </div></article>)}</div>
        {!snapshot.goals.some((entry) => goalHistory === (instant(entry.deadline) < Date.now())) && <Empty title={goalHistory ? 'No past goals' : 'No active shared goals'} icon={<Target size={21} />}>{accepted.length ? 'Create a goal or accept an invitation.' : <Link className="text-action" to="/friends">Add a friend <ArrowRight size={14} /></Link>}</Empty>}
      </section>}
    {selected && <Modal title={'Sharing with ' + selected.name} compact close={() => setSettingFriend(null)}><div className="dialog-body form-stack">
      {Object.entries(permissionLabels).map(([permission, label]) => <label className="checkbox-row" key={permission}><input type="checkbox" disabled={busy} checked={Boolean(selected.permissions[permission as keyof typeof permissionLabels])} onChange={(event) => void run(() => social.request('lock_permission', { target_id: selected.id, setting: permission, enabled: event.target.checked }))} /> {label}</label>)}
      <ErrorText>{error}</ErrorText><p className="muted">Sharing starts when enabled and can be revoked here.</p></div></Modal>}
    {showCreate && <GoalForm prefs={prefs} friends={accepted} close={() => setShowCreate(false)} run={run} />}
    {goal && account && <GoalDetail goal={goal} prefs={prefs} account={account} close={() => setGoalId(null)} />}
    {alertSettings && profile && <AlertForm profile={profile} run={run} close={() => setAlertSettings(false)} />}
    {deleteAccount && <Modal compact title="Delete your online account?" close={() => setDeleteAccount(false)}><div className="dialog-body form-stack"><p>Confirm removal of your online profile, friendships, and online records. The local workspace will remain on this device.</p>
      <Field label="Type DELETE to confirm"><input value={deleteText} onChange={(event) => setDeleteText(event.target.value)} /></Field><div className="button-row end"><Button tone="danger" disabled={deleteText !== 'DELETE' || busy} onClick={() => void run(async () => {
        await social.request('lock_delete_account')
        await mutate((draft) => {
          draft.syncAccount = null; draft.sync = draft.sync.filter((entry) => entry.account !== account)
          draft.conflicts = draft.conflicts.filter((entry) => entry.account !== account)
          draft.goalOutbox = draft.goalOutbox.filter((entry) => entry.account !== account)
        }, { remote: true })
        await signOut()
        setDeleteAccount(false)
      })}>Delete account</Button></div></div></Modal>}
  </>
}
