import { addDays, atLocal, localDay, localTime, weekday } from './calendar'
import { instant, iso, newId, stableId, type Workspace } from './model'
import { type Directive, type Intention, type Opportunity, type Reinforcement, type ReviewKind, type Trigger } from './reinforcementModel'

export const minute = 60_000
export const reviewTitles = { morning: 'Morning activation', midday: 'Midday recalibration', evening: 'Evening reset', weekly: 'Weekly behavioral review' }
export const triggerLabels: Record<Trigger, string> = {
  time: 'Scheduled time', startup: 'Lock It opens', login: 'Windows sign-in via autostart',
  resume: 'Lock It resumes after inactivity', 'task-completed': 'A Lock It task is completed',
  'focus-begin': 'A focus session begins', 'focus-end': 'A focus session ends',
  'routine-begin': 'I report beginning a routine', 'routine-end': 'I report ending a routine',
  'check-in': 'A scheduled check-in is ready', reported: 'I report a real-world situation',
  foreground: 'A selected Windows app comes to the foreground', manual: 'I open this intention',
}
export const manualTriggers = new Set<Trigger>(['routine-begin', 'routine-end', 'reported', 'manual'])

const defaults = [
  ['Begin intentionally', 'Do not let your phone or immediate entertainment dictate the beginning of your day.'],
  ['Act before negotiating', 'Begin small, necessary tasks before overthinking them.'],
  ['Effort before entertainment', 'Complete meaningful priorities before defaulting to recreational stimulation.'],
  ['Accept manageable discomfort', 'Do not automatically escape boredom, confusion, inconvenience, or manageable frustration.'],
  ['Review and reset', 'Reflect on today and prepare the environment for tomorrow.'],
] as const

export function blankDirective(now: number, order: number): Directive {
  return { id: newId(), title: '', description: '', explanation: '', reason: '', goals: '', habits: '',
    priority: 2, active: true, order, icon: '', createdAt: iso(now), updatedAt: iso(now),
    reminders: true, pinned: true, reviewDay: null, archivedAt: null }
}

export function starterDirectives(data: Reinforcement, now: number) {
  for (const [title, description] of defaults) {
    if (data.directives.some((item) => item.id === stableId('default-directive', title))) continue
    data.directives.push({ ...blankDirective(now, data.directives.length), id: stableId('default-directive', title), title, description })
  }
}

export function blankIntention(now: number, directiveId: string | null = null): Intention {
  return { id: newId(), directiveId, trigger: 'manual', situation: '', action: '', minimum: '', reason: '',
    time: '07:00', days: [0, 1, 2, 3, 4, 5, 6], active: true, reminder: true, taskId: null, habit: '',
    createdAt: iso(now), updatedAt: iso(now) }
}

export function activeDirectives(data: Reinforcement) {
  return data.directives.filter((item) => item.active && !item.archivedAt).sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
}

export function activeIntentions(data: Reinforcement) {
  const active = new Set(activeDirectives(data).map((item) => item.id))
  return data.intentions.filter((item) => item.active && (!item.directiveId || active.has(item.directiveId)))
}

interface Cue {
  id: string
  intentionId: string | null
  review: ReviewKind | null
  day: string
  due: number
  source: Opportunity['source']
  priority: number
  cue: boolean
}
export interface Signal { kind: Trigger | 'behavior'; key: string; taskId?: string; intentionId?: string }

function cueFor(intention: Intention, day: string, due: number, source: Cue['source'], key: string, directives: Map<string, Directive>): Cue {
  const directive = intention.directiveId ? directives.get(intention.directiveId) : undefined
  return { id: stableId('intention-opportunity', intention.id + ':' + key), intentionId: intention.id, review: null,
    day, due, source, priority: directive?.priority ?? 2, cue: intention.reminder && directive?.reminders !== false }
}

function reviewCue(review: ReviewKind, day: string, due: number): Cue {
  return { id: stableId('reinforcement-review', review + ':' + day), intentionId: null, review, day,
    due, source: 'review', priority: 2, cue: true }
}

function plannedCues(data: Reinforcement, day: string, zone: string, intentions: Intention[], directives: Map<string, Directive>) {
  const currentWeekday = weekday(day)
  const scheduled = intentions.filter((item) => item.trigger === 'time' && item.days.includes(currentWeekday))
    .map((item) => cueFor(item, day, atLocal(day, item.time, zone), 'time', day, directives)).filter((item) => item.cue)
  const reviews = [...new Set(data.settings.reviews)]
    .filter((review) => review !== 'weekly' || currentWeekday === data.settings.weeklyDay)
    .map((review) => reviewCue(review, day, atLocal(day, data.settings[review], zone)))
  return [...scheduled, ...reviews]
}

function opportunity(cue: Cue, expiry: number, eligible: boolean): Opportunity {
  return { id: cue.id, intentionId: cue.intentionId, review: cue.review, source: cue.source, day: cue.day,
    dueAt: iso(cue.due), expiresAt: iso(cue.due + expiry * minute), status: 'scheduled', snoozeUntil: null,
    acknowledgedAt: null, dismissedAt: null, startedAt: null, reportedAt: null, eligible,
    awareness: 'unknown', execution: 'unknown', failure: null, notes: '', cueHelpful: null, initiationMinutes: null }
}

export function reinforcementLabel(data: Reinforcement, event: Pick<Opportunity, 'intentionId' | 'review'>) {
  return event.review ? reviewTitles[event.review] : data.intentions.find((item) => item.id === event.intentionId)?.action ?? 'Intention check-in'
}

export function upcomingReinforcement(workspace: Workspace, now: number) {
  const data = workspace.reinforcement
  if (!workspace.preferences || !data.settings.enabled) return undefined
  const zone = workspace.preferences.zone
  const today = localDay(now, zone)
  const active = activeIntentions(data)
  const directives = new Map(activeDirectives(data).map((item) => [item.id, item]))
  const known = new Set(data.opportunities.map((item) => item.id))
  const rest = new Set(workspace.plans.filter((item) => item.kind === 'rest').map((item) => item.day))
  const cues = Array.from({ length: 8 }, (_, index) => addDays(today, index))
    .filter((day) => data.settings.restDays || !rest.has(day))
    .flatMap((day) => plannedCues(data, day, zone, active, directives))
    .filter((item) => item.due >= now && !known.has(item.id))
  for (const event of data.opportunities) {
    if (event.status === 'snoozed' && event.snoozeUntil && instant(event.snoozeUntil) >= now) {
      cues.push({ ...event, due: instant(event.snoozeUntil), priority: 2, cue: true })
    }
  }
  return cues.sort((a, b) => a.due - b.due || b.priority - a.priority)[0]
}

export function workspaceSignals(before: Workspace, after: Workspace): Signal[] {
  const beforeTasks = new Set(before.taskEvents.map((item) => item.id))
  const signals: Signal[] = after.taskEvents.filter((item) => item.kind === 'completed' && !beforeTasks.has(item.id))
    .map((item) => ({ kind: 'task-completed', key: item.id, taskId: item.taskId }))
  const beforeSessions = new Map(before.sessions.map((item) => [item.id, item]))
  for (const session of after.sessions) {
    const prior = beforeSessions.get(session.id)
    if (!prior) signals.push({ kind: 'focus-begin', key: session.id, taskId: session.taskId ?? undefined })
    if (session.endedAt && !prior?.endedAt) signals.push({ kind: 'focus-end', key: session.id, taskId: session.taskId ?? undefined })
  }
  const served = new Set(before.checks.filter((item) => item.servedAt).map((item) => item.id))
  for (const check of after.checks) {
    if (check.servedAt && !check.recoveredAt && !check.answeredAt && !served.has(check.id)) {
      signals.push({ kind: 'check-in', key: check.id, taskId: check.taskId ?? undefined })
    }
  }
  return signals
}

function quietHours(local: string, from: string, until: string) {
  return from < until ? local >= from && local < until : from > until && (local >= from || local < until)
}

export function canSendDesktopCue(workspace: Workspace) {
  if (!workspace.reinforcement.device.desktop) return false
  const sync = workspace.piSync
  return !sync?.enabled || sync.preferredReminder === sync.deviceId
}

export function reconcileReinforcement(workspace: Workspace, now: number, signals: Signal[] = []) {
  const data = workspace.reinforcement
  const prefs = workspace.preferences
  const { settings, device } = data
  if (!prefs || !settings.enabled) return
  const day = localDay(now, prefs.zone)
  const rest = new Set(workspace.plans.filter((plan) => plan.kind === 'rest').map((plan) => plan.day))
  const intentions = activeIntentions(data)
  const active = new Map(intentions.map((item) => [item.id, item]))
  const directives = new Map(activeDirectives(data).map((item) => [item.id, item]))
  const known = new Set(data.opportunities.map(({ id }) => id))
  const recent = [addDays(day, -1), day].filter((date) => settings.restDays || !rest.has(date))
    .flatMap((date) => plannedCues(data, date, prefs.zone, intentions, directives))
    .filter(({ due }) => due <= now && due + settings.expiry * minute > now && (!settings.createdAt || due >= instant(settings.createdAt)))
  if (settings.restDays || !rest.has(day)) for (const signal of signals) {
    for (const intention of intentions) {
      if ((signal.kind !== 'behavior' && signal.kind !== intention.trigger) || !intention.days.includes(weekday(day))) continue
      if (signal.intentionId ? signal.intentionId !== intention.id : intention.taskId && signal.taskId !== intention.taskId) continue
      const key = ['startup', 'login', 'resume', 'foreground', 'behavior'].includes(signal.kind) ? day + ':' + signal.kind : signal.key
      const cue = cueFor(intention, day, now, signal.kind, key, directives)
      if (cue.cue) recent.push(cue)
    }
  }
  for (const cue of recent) if (!known.has(cue.id)) {
    known.add(cue.id)
    data.opportunities.push(opportunity(cue, settings.expiry, true))
  }
  for (const entry of data.opportunities) {
    if (entry.status !== 'scheduled' && entry.status !== 'snoozed') continue
    if (!settings.restDays && rest.has(entry.day)) {
      entry.eligible = false
      entry.status = 'expired'
    } else if (now >= instant(entry.expiresAt)) entry.status = 'expired'
  }
  if (device.quiet || settings.pausedUntil && now < instant(settings.pausedUntil) ||
      quietHours(localTime(now, prefs.zone), settings.quietFrom, settings.quietUntil) ||
      settings.respectFocus && workspace.sessions.some((item) => !item.endedAt && item.resumedAt)) return

  const today = device.deliveries.filter((item) => item.day === day)
  if (today.length >= settings.limit) return
  const lastDelivery = new Map(device.deliveries.map((item) => [item.id, instant(item.at)]))
  const cooling = today.filter((item) => now - instant(item.at) < settings.cooldown * minute)
  const lastDismissal = new Map<string, number>()
  const topic = (entry: Opportunity) => entry.intentionId ?? entry.review ?? ''
  for (const entry of data.opportunities) if (entry.dismissedAt) {
    const key = topic(entry)
    lastDismissal.set(key, Math.max(lastDismissal.get(key) ?? -Infinity, instant(entry.dismissedAt)))
  }
  const remindAt = (entry: Opportunity) => instant(entry.snoozeUntil ?? entry.dueAt)
  const priority = (entry: Opportunity) => directives.get(active.get(entry.intentionId ?? '')?.directiveId ?? '')?.priority ?? 2
  const next = data.opportunities.filter((entry) =>
    (entry.status === 'scheduled' || entry.status === 'snoozed') && entry.eligible && entry.source !== 'manual' && remindAt(entry) <= now &&
    !cooling.some((item) => entry.status !== 'snoozed' || item.id !== entry.id) &&
    (!entry.intentionId || (active.get(entry.intentionId)?.reminder &&
      directives.get(active.get(entry.intentionId)?.directiveId ?? '')?.reminders !== false)) &&
    (lastDelivery.get(entry.id) ?? -Infinity) < remindAt(entry) &&
    now - (lastDismissal.get(topic(entry)) ?? -Infinity) >= settings.cooldown * minute)
    .sort((a, b) => priority(b) - priority(a) || remindAt(a) - remindAt(b) || a.id.localeCompare(b.id))[0]
  if (!next) return
  const channel = canSendDesktopCue(workspace) ? 'desktop' : 'in-app'
  device.deliveries = device.deliveries.filter((item) => item.day >= addDays(day, -100))
  device.deliveries.push({ id: next.id, at: iso(now), channel, day })
  const variation = settings.varyWording && weekday(day) % 2 === 1
  const noticeId = 'intent:' + next.id + ':' + remindAt(next)
  if (!workspace.notifications.some((item) => item.id === noticeId)) workspace.notifications.push({ id: noticeId, at: iso(now), group: 'Intentions',
    title: next.review ? reviewTitles[next.review] : variation ? 'Pause for your next action' : 'Intention reminder',
    body: variation ? 'Take a moment to choose what comes next.' : 'Open Lock It to review your next step.',
    path: '/intentions?event=' + next.id, read: false })
}

export function openOpportunity(workspace: Workspace, target: Intention | ReviewKind, now: number) {
  const data = workspace.reinforcement
  const day = localDay(now, workspace.preferences?.zone ?? 'UTC')
  const existing = data.opportunities.findLast((entry) => entry.day === day &&
    (typeof target === 'string' ? entry.review === target : entry.intentionId === target.id) &&
    (typeof target === 'string' || ['scheduled', 'acknowledged', 'snoozed'].includes(entry.status)))
  if (existing) return existing
  const cue = typeof target === 'string' ? reviewCue(target, day, now) :
    cueFor(target, day, now, manualTriggers.has(target.trigger) && target.trigger !== 'manual' ? target.trigger : 'manual', newId(), new Map())
  const eligible = data.settings.restDays || !workspace.plans.some((item) => item.kind === 'rest' && item.day === day)
  const record = opportunity(cue, data.settings.expiry, eligible)
  data.opportunities.push(record)
  return record
}

export function respondToCue(entry: Opportunity, action: 'acknowledge' | 'start' | 'snooze' | 'dismiss', now: number) {
  if (entry.status === 'reported') return
  if (action === 'snooze' && entry.source !== 'manual' && now < instant(entry.expiresAt)) {
    const due = now + 10 * minute
    entry.snoozeUntil = iso(due)
    entry.expiresAt = iso(Math.max(instant(entry.expiresAt), due + 5 * minute))
    entry.status = 'snoozed'
  } else if (action === 'dismiss') {
    entry.status = 'dismissed'
    entry.dismissedAt = iso(now)
  } else if (action !== 'snooze') {
    entry.status = 'acknowledged'
    entry.acknowledgedAt ??= iso(now)
    if (action === 'start') entry.startedAt ??= iso(now)
  }
}

export const quickReports = {
  'Remembered and completed': ['timely', 'completed'],
  'Remembered but did not complete': ['timely', 'not-completed'],
  'Remembered too late': ['late', 'unknown'],
  'Forgot entirely': ['forgot', 'unknown'],
  'Report execution only': ['unknown', 'unknown'],
  'Not applicable': ['unknown', 'unknown'],
} as const

export function recordOpportunity(entry: Opportunity, result: keyof typeof quickReports, now: number) {
  const [awareness, execution] = quickReports[result]
  entry.awareness = awareness
  entry.execution = execution
  if (result === 'Not applicable') entry.eligible = false
  entry.status = 'reported'
  entry.reportedAt = iso(now)
}
