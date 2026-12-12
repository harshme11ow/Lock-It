import { lazy, Suspense, useEffect, useState } from 'react'
import { Link, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { Activity, Bell, CalendarDays, ChartNoAxesCombined, ChevronDown, CircleCheck, CircleHelp, CircleUserRound, Cloud, CloudOff, Compass, Crosshair, HeartPulse, LayoutDashboard, ListTodo, Menu, MessageSquareCheck, Settings2, Target, UsersRound, X } from 'lucide-react'
import { useWorkspace } from './workspace'
import { defaultPreferences, instant } from '../domain/model'
import { formatDay, formatTime, localDay } from '../domain/calendar'
import { Button, Empty, Modal } from '../components/ui'
import { refreshOnline, social, useOnline } from '../services/social'
import { onNativeHeartbeat, onNativeNotification } from '../services/native'
import { connectPiAutomatically, piAvailable, piSyncLabel, startPiEnrollment, startPiSync, usePiConnection, usePiEnrollment } from '../services/piSync'
import { checkInPath, validNotificationPath } from '../domain/notifications'
import { nextActionableCheck } from '../domain/scheduling'
import Settings, { Onboarding } from '../pages/Settings'
import { useDesktopIntentions } from './desktopIntentions'

const Overview = lazy(() => import('../pages/Overview'))
const Tasks = lazy(() => import('../pages/Tasks'))
const CheckIns = lazy(() => import('../pages/CheckIns'))
const Analytics = lazy(() => import('../pages/Analytics'))
const Focus = lazy(() => import('../pages/Focus'))
const Wellness = lazy(() => import('../pages/Wellness'))
const Social = lazy(() => import('../pages/Social'))
const Intentions = lazy(() => import('../pages/Intentions'))

const navigation = [
  { heading: 'WORKSPACE', items: [
    { to: '/', label: 'Overview', icon: LayoutDashboard },
    { to: '/tasks', label: 'My Tasks', icon: ListTodo },
    { to: '/check-ins', label: 'Check-Ins', icon: MessageSquareCheck },
    { to: '/intentions', label: 'Intentions', icon: Compass },
    { to: '/analytics', label: 'Analytics', icon: ChartNoAxesCombined },
    { to: '/focus', label: 'Focus Mode', icon: Crosshair },
  ] },
  { heading: 'TOGETHER', items: [
    { to: '/goals', label: 'Shared Goals', icon: Target },
    { to: '/friends', label: 'Friends', icon: UsersRound },
  ] },
  { heading: 'PERSONAL', items: [
    { to: '/wellness', label: 'Wellness', icon: HeartPulse },
    { to: '/settings', label: 'Settings', icon: Settings2 },
  ] },
]

export function App() {
  const { data, mode, now, status, error, load, mutate, tick, clearError } = useWorkspace()
  const [drawer, setDrawer] = useState(false)
  const [notifications, setNotifications] = useState(false)
  const [notificationHistory, showNotificationHistory] = useState(false)
  const [setup, setSetup] = useState(false)
  const [setupDismissed, setSetupDismissed] = useState(false)
  const location = useLocation()
  const navigate = useNavigate()
  const { session, phase, snapshot } = useOnline()
  const piPhase = usePiConnection((state) => state.phase)
  const piLabel = mode === 'personal' && data.piSync ? piSyncLabel(data.piSync, piPhase) : ''
  const { connecting, error: enrollmentError } = usePiEnrollment()
  const canConnect = piAvailable && status === 'ready' && mode === 'personal' &&
    Boolean(data.preferences && !data.piSync && !data.syncAccount)
  const setupPending = canConnect && data.preferences?.piSetup !== 'off'
  const account = mode === 'personal' ? session?.user.id : undefined
  const prefs = data.preferences ?? defaultPreferences()
  useDesktopIntentions()
  const day = localDay(now, prefs.zone)
  const score = data.scores.find((entry) => entry.day === day)?.value
  const next = nextActionableCheck(data.checks, now)
  const onlineNotices = account ? snapshot?.inbox ?? [] : []
  const unread = data.notifications.filter((notice) => !notice.read).length + onlineNotices.filter((notice) => !notice.read_at).length
  useEffect(() => {
    void load()
    const resume = () => tick(true)
    const interval = window.setInterval(() => tick(), 1000)
    window.addEventListener('focus', resume)
    document.addEventListener('visibilitychange', resume)
    return () => {
      clearInterval(interval)
      window.removeEventListener('focus', resume)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [load, tick])
  useEffect(startPiSync, [])
  useEffect(startPiEnrollment, [])
  useEffect(() => onNativeNotification((path) => {
    if (validNotificationPath(path) || ['/tasks?new=1', '/intentions?quick=1', '/intentions?tab=directives'].includes(path)) navigate(path)
  }), [navigate])
  useEffect(() => mode === 'personal' ? onNativeHeartbeat(() => tick(true)) : undefined, [mode, tick])
  useEffect(() => {
    if (!account) return
    const refresh = () => { void refreshOnline(account) }
    const offline = () => { useOnline.setState({ phase: 'offline' }) }
    refresh()
    const interrupt = social.subscribe(account, refresh)
    const poll = window.setInterval(refresh, 60_000)
    window.addEventListener('online', refresh)
    window.addEventListener('offline', offline)
    window.addEventListener('focus', refresh)
    return () => {
      interrupt()
      clearInterval(poll)
      window.removeEventListener('online', refresh)
      window.removeEventListener('offline', offline)
      window.removeEventListener('focus', refresh)
    }
  }, [account])
  useEffect(() => {
    const handle = (event: KeyboardEvent) => { if (event.key === 'Escape') { setNotifications(false); setDrawer(false) } }
    window.addEventListener('keydown', handle)
    return () => window.removeEventListener('keydown', handle)
  }, [])

  async function start() {
    await load('personal')
    if (!useWorkspace.getState().data.preferences) setSetup(true)
  }

  return <div className={'app-shell' + (prefs.lowMotion ? ' reduce-motion' : '')}>
    <a className="skip-link" href="#main-content" onClick={(event) => { event.preventDefault(); document.getElementById('main-content')?.focus() }}>Skip to content</a>
    {drawer && <button className="sidebar-overlay" aria-label="Close navigation" onClick={() => setDrawer(false)} />}
    <aside className={'sidebar' + (drawer ? ' sidebar-open' : '')}>
      <Link className="brand" to="/" onClick={() => setDrawer(false)}><img src="/lock.svg" alt="" width="36" height="36" /><span>Lock<span className="brand-space"> It</span><small>ACCOUNTABILITY</small></span></Link>
      <nav aria-label="Main navigation">
        {navigation.map((section) => <div className="nav-section" key={section.heading}>
          <p>{section.heading}</p>
          {section.items.map(({ to, label, icon: Icon }) => <NavLink end={to === '/'} to={to} key={to} onClick={() => setDrawer(false)}><Icon size={18} strokeWidth={1.75} /><span>{label}</span></NavLink>)}
        </div>)}
      </nav>
      <div className="sidebar-bottom">
        <div className="local-card"><span className="local-icon">{piLabel ? <Cloud size={17} /> : <CloudOff size={17} />}</span><div><strong>{piLabel ? 'HarshyPi workspace' : data.syncAccount ? 'Task sync enabled' : 'Local workspace'}</strong><small>{piLabel || (data.syncAccount ? phase === 'connected' && account === data.syncAccount ? 'Connected' : 'Waiting for connection' : 'Your data saves here')}</small>
          {canConnect && !setupPending && <button type="button" className="sidebar-sync-link" onClick={() => {
            setDrawer(false)
            void mutate((draft) => { if (draft.preferences && !draft.piSync && !draft.syncAccount) draft.preferences.piSetup = 'review' }, { piRemote: true })
          }}>Connect workspace</button>}
        </div></div>
        <Link className="help-link" to="/settings"><CircleHelp size={17} /> Workspace settings</Link>
      </div>
    </aside>
    <div className="app-body">
      <header className="topbar">
        <button className="icon-button menu-button" aria-label="Open navigation" onClick={() => setDrawer(true)}><Menu size={21} /></button>
        <div className="top-date"><CalendarDays size={16} /><span>{formatDay(day, prefs.dateFormat === 'short' ? { month: 'numeric', day: 'numeric', year: 'numeric' } : { weekday: 'long', month: 'long', day: 'numeric' })}</span></div>
        <div className="top-actions">
          {mode === 'demo' && <><span className="demo-tag"><span /> Demo mode</span><Button className="workspace-button" tone="secondary" onClick={() => void start()}>Start my workspace</Button></>}
          <Link className="top-metric" to="/" aria-label={score == null ? 'No daily score' : 'Daily score ' + Math.round(score) + '%'}><Activity size={15} /><span>{score == null ? 'Unrated' : Math.round(score) + '%'}</span></Link>
          <Link className="top-metric next-metric" to={next ? checkInPath(next.id) : '/check-ins'}><MessageSquareCheck size={15} /><span>{next ? instant(next.at) > now ? formatTime(next.at, prefs) : 'Check in now' : 'No check-in'}</span></Link>
          {piLabel && <Link className="top-metric top-sync" to="/settings#synchronization" aria-label={piLabel + '. Open synchronization settings'} title={piLabel}>
            {piPhase === 'offline' || piPhase === 'unavailable' ? <CloudOff size={16} /> : <Cloud size={16} />}<span>{piLabel}</span>
          </Link>}
          <div className="top-divider" />
          <div className="notification-anchor">
            <button className="icon-button notification-button" aria-label={unread ? 'Notifications, ' + unread + ' unread' : 'Notifications'} aria-expanded={notifications} onClick={() => setNotifications(!notifications)}><Bell size={19} />{unread > 0 && <i />}</button>
            {notifications && <div className="notification-popover"><div className="popover-title"><h2>Notifications</h2>{unread > 0 && <button type="button" onClick={() => {
              void mutate((draft) => { for (const notice of draft.notifications) notice.read = true })
              if (account && onlineNotices.some((notice) => !notice.read_at)) {
                void social.request('lock_read_inbox').then(() => refreshOnline(account)).catch(() => undefined)
              }
            }}>Mark all read</button>}</div>
              {!data.notifications.length && !onlineNotices.length && <Empty title="You’re all caught up" icon={<CircleCheck size={20} />} />}
              {onlineNotices.slice(0, 12).map((notice) => <Link key={notice.id} className={'notice-item' + (notice.read_at ? '' : ' unread')} to={notice.kind.startsWith('goal') ? '/goals' : '/friends'} onClick={() => setNotifications(false)}><strong>{notice.sender} · {notice.kind}</strong><small>{formatTime(notice.at, prefs)}</small></Link>)}
              {[...data.notifications].reverse().slice(0, 15).map((notice) => <Link key={notice.id} to={validNotificationPath(notice.path) ? notice.path : '/'} className={'notice-item' + (notice.read ? '' : ' unread')} onClick={() => {
                setNotifications(false)
                void mutate((draft) => { const item = draft.notifications.find((entry) => entry.id === notice.id); if (item) item.read = true })
              }}><strong>{notice.title}</strong><span>{notice.body}</span><small>{formatTime(notice.at, prefs)}</small></Link>)}
              <button className="notice-item text-action" onClick={() => { setNotifications(false); showNotificationHistory(true) }}>Notification history</button>
            </div>}
          </div>
          <Link className="profile-link" to="/settings" aria-label="Profile and settings"><span className="avatar">{prefs.name ? prefs.name.slice(0, 1).toUpperCase() : <CircleUserRound size={16} />}</span><span className="profile-name">{prefs.name || 'Profile'}</span><ChevronDown size={13} /></Link>
        </div>
      </header>
      <main id="main-content" tabIndex={-1} className="main-content">
        {error && status !== 'failed' && <div className="error-banner" role="alert"><span>{error}</span><button className="icon-button" aria-label="Dismiss error" onClick={clearError}><X size={17} /></button></div>}
        {setupPending && <div className="sync-setup-banner panel">
          <p role="status">{connecting ? 'Connecting your workspace…' : enrollmentError || 'Waiting to connect your workspace…'}</p>
          <div className="button-row">
            {enrollmentError && <Button tone="secondary" onClick={() => void connectPiAutomatically()}>Try again</Button>}
            <Button tone="quiet" onClick={() => void mutate((draft) => {
              if (draft.preferences) draft.preferences.piSetup = 'off'
            }, { piRemote: true })}>Use this computer only</Button>
          </div>
        </div>}
        {status === 'failed' ? <Empty title="Workspace unavailable"><p>{error}</p><Button onClick={() => void load()}>Retry</Button></Empty>
          : status === 'loading' ? <div className="loading workspace-loading" role="status"><img src="/lock.svg" width="44" height="44" alt="" />Opening workspace…</div>
          : mode === 'personal' && !data.preferences ? <div className="welcome panel page-entry"><img src="/lock.svg" width="52" height="52" alt="" /><h1>Welcome to Lock It</h1><p>Set up a private workspace for your daily commitments and check-ins.</p><div className="button-row"><Button onClick={() => setSetup(true)}>Set up workspace</Button><Button tone="secondary" onClick={() => void load('demo')}>Explore demo</Button></div></div>
          : <Suspense fallback={<div className="loading route-loading" role="status">Loading…</div>}>
            <div className="page-entry" key={location.pathname}>
              <Routes location={location}>
                <Route path="/" element={<Overview />} />
                <Route path="/tasks" element={<Tasks />} />
                <Route path="/check-ins" element={<CheckIns />} />
                <Route path="/intentions" element={<Intentions />} />
                 <Route path="/analytics" element={<Analytics />} />
                <Route path="/focus" element={<Focus />} />
                <Route path="/wellness" element={<Wellness />} />
                <Route path="/settings" element={<Settings />} />
                <Route path="/friends" element={<Social key="friends" view="friends" />} />
                <Route path="/goals" element={<Social key="goals" view="goals" />} />
                <Route path="*" element={<Empty title="Page not found"><Link to="/">Return to overview</Link></Empty>} />
              </Routes>
            </div>
          </Suspense>}
      </main>
    </div>
    {status === 'ready' && mode === 'personal' && !data.preferences && (setup || piAvailable && !setupDismissed) &&
      <Onboarding close={() => { setSetup(false); setSetupDismissed(true) }} />}
    {notificationHistory && <Modal title="Notification history" close={() => showNotificationHistory(false)}>
      <div className="dialog-body history-list">
        {!data.notifications.length && <Empty title="No local notifications yet" />}
        {[...data.notifications].reverse().map((notice) => <div key={notice.id}><Bell size={16} /><span>
          <Link to={validNotificationPath(notice.path) ? notice.path : '/'} onClick={() => {
            showNotificationHistory(false)
            void mutate((draft) => { const item = draft.notifications.find((entry) => entry.id === notice.id); if (item) item.read = true })
          }}><strong>{notice.title}</strong></Link>
          <small>{formatDay(localDay(instant(notice.at), prefs.zone))} · {formatTime(notice.at, prefs)} · {notice.body}</small></span></div>)}
      </div>
    </Modal>}
  </div>
}
