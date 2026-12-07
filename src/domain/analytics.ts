import { addDays, localDay, localTime, weekday } from './calendar'
import { instant, type Workspace } from './model'

export function summarize(data: Workspace, from: string, to: string) {
  const zone = data.preferences?.zone ?? 'UTC'
  const inRange = (day: string) => day >= from && day <= to
  const scores = data.scores.filter((entry) => inRange(entry.day) && entry.finalAt && entry.value !== null)
    .sort((a, b) => a.day.localeCompare(b.day))
  const tasks = data.tasks.filter((entry) => inRange(entry.day) && !entry.deletedAt
    && !['Excused', 'Cancelled', 'Rescheduled'].includes(entry.status))
  const completed = tasks.filter((entry) => entry.completedAt)
  const checks = data.checks.filter((entry) => inRange(entry.day) && entry.status !== 'dismissed' && (entry.answeredAt || entry.eligible))
  const sessions = data.sessions.filter((entry) => entry.endedAt && inRange(localDay(instant(entry.startedAt), zone)))
  const recovery = data.recovery.filter((entry) => inRange(localDay(instant(entry.start), zone)))
  const obstacles = data.responses.filter((entry) => ['Missed', 'Partial'].includes(entry.answers.outcome)
    && inRange(localDay(instant(entry.at), zone)) && entry.answers.detail)
  return { scores, tasks, completed, checks, sessions, recovery, obstacles,
    average: scores.length ? scores.reduce((sum, entry) => sum + (entry.value ?? 0), 0) / scores.length : null,
    minutes: Math.round(sessions.reduce((sum, entry) => sum + entry.elapsed, 0) / 60_000),
    planned: tasks.reduce((sum, item) => sum + item.estimate, 0),
    answered: checks.filter((entry) => entry.answeredAt).length,
    recovered: recovery.filter((entry) => entry.completedAt).length,
  }
}

export function heatmap(data: Workspace, from: string, to: string) {
  const zone = data.preferences?.zone ?? 'UTC'
  const cells = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => ({ completed: 0, due: 0, adhered: 0, focus: 0, missed: 0 })))
  const inside = (day: string) => day >= from && day <= to
  const coordinate = (at: string) => {
    const time = instant(at)
    return cells[weekday(localDay(time, zone))][Number(localTime(time, zone).slice(0, 2))]
  }
  for (const task of data.tasks) {
    if (task.completedAt && inside(localDay(instant(task.completedAt), zone))) coordinate(task.completedAt).completed += 1
  }
  for (const plan of data.plans.filter((item) => inside(item.day) && item.kind === 'committed')) {
    for (const commitment of plan.commitments) {
      const task = data.tasks.find((item) => item.id === commitment.taskId)
      if (task?.status === 'Excused' || (!task?.completedAt && !data.scores.find((item) => item.day === plan.day)?.finalAt)) continue
      const cell = coordinate(commitment.dueAt)
      cell.due += 1
      if (!task?.completedAt || instant(task.completedAt) > instant(commitment.dueAt)) cell.missed += 1
      else cell.adhered += 1
    }
  }
  for (const session of data.sessions.filter((entry) => entry.endedAt && inside(localDay(instant(entry.startedAt), zone)))) {
    coordinate(session.startedAt).focus += Math.round(session.elapsed / 60_000)
  }
  return cells
}

export function windows(cells: ReturnType<typeof heatmap>, sample: number) {
  if (sample < 7) return null
  const groups = Array.from({ length: 8 }, (_, index) => {
    let due = 0
    let adhered = 0
    for (const row of cells) for (const cell of row.slice(index * 3, index * 3 + 3)) {
      due += cell.due
      adhered += cell.adhered
    }
    return { hour: index * 3, due, rate: due ? adhered / due : 0 }
  }).filter((entry) => entry.due >= 5).sort((a, b) => b.rate - a.rate)
  if (groups.length < 2 || groups[0].rate === groups.at(-1)?.rate) return null
  return { best: groups[0], worst: groups.at(-1)! }
}

export const lastWeek = (today: string) => [addDays(today, -7), addDays(today, -1)] as const
