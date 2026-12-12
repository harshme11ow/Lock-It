import { addDays, atLocal, localDay, localTime, weekday } from './calendar'
import { type Workspace, instant, iso } from './model'
import { penaltyDeadline } from './scheduling'

export interface NotificationService {
  permitted(): Promise<boolean>
  requestPermission(): Promise<boolean>
  notify(title: string, body: string, path: string): Promise<void>
}

export const checkInPath = (id: string) => '/check-ins?id=' + encodeURIComponent(id)
export const recoveryPath = (id: string) => '/check-ins?recovery=' + encodeURIComponent(id)

export function validNotificationPath(path: string) {
  return /^\/(?:tasks|check-ins|focus|friends|goals|analytics|intentions)?$/.test(path)
    || /^\/check-ins\?(?:id|recovery)=[A-Za-z0-9_.~%:!-]{1,600}$/.test(path)
    || /^\/tasks\?edit=[A-Fa-f0-9-]{36}$/.test(path)
    || /^\/intentions\?event=[A-Fa-f0-9-]{36}$/.test(path)
    || /^\/intentions\?tab=(?:review|schedule)$/.test(path)
}

export function nativeBatch(notices: Workspace['notifications'], now: number) {
  const window = 5 * 60_000
  const priority = (entry: Workspace['notifications'][number]) => entry.group === 'Recovery' || entry.group === 'Accountability' ? 0 : 1
  return notices.filter((entry) => now - instant(entry.at) <= window)
    .sort((a, b) => priority(a) - priority(b)).slice(0, 2)
}

export function queueNotifications(workspace: Workspace, now: number) {
  const prefs = workspace.preferences
  if (!prefs) return
  const today = localDay(now, prefs.zone)
  const known = new Set(workspace.notifications.map((entry) => entry.id))
  const add = (id: string, group: string, title: string, body: string, path: string) => {
    if (known.has(id)) return
    known.add(id)
    workspace.notifications.push({ id, at: iso(now), group, title, body, path, read: false })
  }
  if (localTime(now, prefs.zone) >= prefs.planning && !workspace.plans.some((plan) => plan.day === today)) {
    add('plan:' + today, 'Planning', 'Plan your day', 'Review today’s commitments before you lock the plan.', '/')
  }
  const recovered = workspace.checks.filter((entry) => entry.recoveredAt === iso(now) && !entry.answeredAt)
  if (recovered.length) {
    add('reopened:' + recovered[0].id, 'Accountability', 'Check-ins available after a gap',
      'Review outstanding check-ins. These will not add penalties for time the app could not observe.', '/check-ins')
  }
  for (const check of workspace.checks) {
    if (check.recoveredAt || check.answeredAt || check.status === 'dismissed') continue
    if (check.servedAt && instant(check.at) <= now && check.eligible && (check.day === today || now < penaltyDeadline(check))) {
      add(check.id + ':at:' + check.at, 'Accountability', 'Check-in ready', 'Share a progress update in Lock It.', checkInPath(check.id))
      if (check.required && penaltyDeadline(check) <= now) {
        add(check.id + ':missed', 'Accountability', 'Check-in past grace period', 'You can still respond or clarify your update.', checkInPath(check.id))
      }
    }
  }
  for (const task of workspace.tasks) {
    if (task.day !== today || task.deletedAt || !task.due || !['Planned', 'In progress'].includes(task.status)) continue
    const deadline = atLocal(today, task.due, prefs.zone)
    if (now >= deadline && now - deadline <= 30 * 60_000) add('due:' + task.id, 'Tasks', 'Task deadline', 'A task is due. Open your planner to review it.', '/tasks?edit=' + task.id)
    else if (deadline >= now && deadline - now <= 15 * 60_000) add('upcoming:' + task.id, 'Tasks', 'Upcoming deadline', 'A task is due within 15 minutes.', '/tasks?edit=' + task.id)
  }
  for (const plan of workspace.recovery) {
    if (!plan.completedAt && instant(plan.start) <= now && localDay(instant(plan.start), prefs.zone) === today) {
      add('recovery:' + plan.id, 'Recovery', 'Recovery action due', 'It’s time for your next step.', recoveryPath(plan.id))
    }
  }
  const previous = addDays(today, -1)
  if (workspace.scores.some((score) => score.day === previous && score.finalAt)) {
    add('debrief:' + previous, 'Reviews', 'Daily debrief ready', 'Review yesterday’s commitments and plan an adjustment.', '/analytics')
  }
  if (weekday(today) === 1 && workspace.scores.some((score) => score.finalAt && score.day >= addDays(today, -7))) {
    add('weekly:' + today, 'Reviews', 'Weekly review ready', 'Review your latest accountability trends.', '/analytics')
  }
}
