import { addDays, atLocal, localDay, localTime, weekday } from './calendar'
import { type Workspace, instant, iso } from './model'

export interface NotificationService {
  permitted(): Promise<boolean>
  requestPermission(): Promise<boolean>
  notify(title: string, body: string, path: string): Promise<void>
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
  for (const check of workspace.checks) {
    if (check.day !== today || check.answeredAt || check.status === 'dismissed') continue
    if (instant(check.at) <= now && check.eligible) {
      add(check.id + ':at:' + check.at, 'Accountability', 'Check-in ready', 'Share a progress update in Lock It.', '/check-ins')
      if (check.required && instant(check.at) + check.grace * 60_000 <= now) {
        add(check.id + ':missed', 'Accountability', 'Check-in past grace period', 'You can still respond or clarify your update.', '/check-ins')
      }
    }
  }
  for (const task of workspace.tasks) {
    if (task.day !== today || task.deletedAt || !task.due || !['Planned', 'In progress'].includes(task.status)) continue
    const deadline = atLocal(today, task.due, prefs.zone)
    if (now >= deadline) add('due:' + task.id, 'Tasks', 'Task deadline', 'A task is due. Open your planner to review it.', '/tasks')
    else if (deadline - now <= 15 * 60_000) add('upcoming:' + task.id, 'Tasks', 'Upcoming deadline', 'A task is due within 15 minutes.', '/tasks')
  }
  for (const plan of workspace.recovery) {
    if (!plan.completedAt && instant(plan.start) <= now && localDay(instant(plan.start), prefs.zone) === today) {
      add('recovery:' + plan.id, 'Recovery', 'Recovery action due', 'It’s time for your next step.', '/check-ins')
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
