import { addDays, localDay, localTime, weekday } from './calendar'
import { instant, type Workspace } from './model'
import { penaltyDeadline } from './scheduling'

function groupBy<T, K>(rows: T[], keyOf: (row: T) => K) {
  const groups = new Map<K, T[]>()
  for (const row of rows) {
    const key = keyOf(row)
    const group = groups.get(key)
    if (group) group.push(row)
    else groups.set(key, [row])
  }
  return groups
}

export function accountability(data: Workspace, from: string, to: string, now: number) {
  const dates = new Map(data.plans.map((plan) => [plan.day, instant(plan.closedAt) - 1]))
  const scores = data.scores.filter((score) => score.day >= from && score.day <= to && score.kind === 'scored')
  const checks = data.checks.filter((check) => check.day >= from && check.day <= to &&
    check.required && check.eligible && check.status !== 'dismissed' && !check.recoveredAt)
    .filter((check) => check.answeredAt && instant(check.answeredAt) <= now ||
      penaltyDeadline(check) <= Math.min(now, dates.get(check.day) ?? now))
  return {
    completed: scores.reduce((total, score) => total + score.completed, 0),
    committed: scores.reduce((total, score) => total + score.committed, 0),
    answered: checks.filter((check) => check.answeredAt && instant(check.answeredAt) <= now).length,
    checks: checks.length,
  }
}

export function recoveryProgress(recovery: Workspace['recovery'], now: number) {
  const completed = recovery.filter((item) => item.completedAt && instant(item.completedAt) <= now)
  const completedIds = new Set(completed.map((item) => item.id))
  const onTime = completed.filter((item) => instant(item.completedAt!) <= instant(item.due)).length
  const pastDue = recovery.filter((item) => !completedIds.has(item.id) && instant(item.due) <= now).length
  return { onTime, late: completed.length - onTime, pastDue, upcoming: recovery.length - completed.length - pastDue }
}

export function scoreTimeline(data: Workspace, day: string) {
  const titles = new Map(data.plans.find((plan) => plan.day === day)?.commitments.map((task) => [task.taskId, task.title]))
  const corrected = new Set(data.scoreCorrections.filter((item) => item.day === day)
    .map((item) => JSON.stringify([item.taskId, instant(item.at)])))
  return data.scoreEvents.filter((event) => event.day === day)
    .sort((a, b) => instant(a.at) - instant(b.at))
    .map((event) => {
      const delta = event.before === null || event.after === null ? null : event.after - event.before
      const category = event.cause.startsWith('Historical excusal of ') ||
        corrected.has(JSON.stringify([event.taskId, instant(event.at)])) ? 'Correction'
        : delta !== null && delta < 0 ? 'Deduction' : 'Other event'
      return { ...event, delta, category, title: event.taskId ? titles.get(event.taskId) : undefined }
    })
}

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
  const commitments = observedDeadlines(data, from, to)
  for (const commitment of commitments) {
    const cell = coordinate(commitment.dueAt)
    cell.due += 1
    if (commitment.onTime) cell.adhered += 1
    else cell.missed += 1
  }
  for (const session of data.sessions.filter((entry) => entry.endedAt && inside(localDay(instant(entry.startedAt), zone)))) {
    coordinate(session.startedAt).focus += Math.round(session.elapsed / 60_000)
  }
  return { cells, observedDays: new Set(commitments.map((item) => item.day)).size }
}

function observedDeadlines(data: Workspace, from: string, to: string) {
  const finalized = new Set(data.scores.filter((item) => item.finalAt && item.kind === 'scored').map((item) => item.day))
  const tasks = new Map(data.tasks.map((task) => [task.id, task]))
  const history = groupBy(data.taskEvents, (event) => event.taskId)
  const corrections = groupBy(data.scoreCorrections, (entry) => entry.day)
  return data.plans.filter((plan) => plan.kind === 'committed' && plan.day >= from && plan.day <= to && finalized.has(plan.day))
    .flatMap((plan) => {
      const close = instant(plan.closedAt)
      const excused = new Set(corrections.get(plan.day)?.map((entry) => entry.taskId))
      return plan.commitments.flatMap((commitment) => {
        const events = history.get(commitment.taskId)
        const historical = events?.reduce<Workspace['taskEvents'][number] | undefined>((latest, event) =>
          instant(event.at) < close && (!latest || instant(event.at) >= instant(latest.at)) ? event : latest, undefined)
        const task = historical?.after ?? (events ? undefined : tasks.get(commitment.taskId))
        if (!task || task.status === 'Excused' || excused.has(task.id)) return []
        return [{ ...commitment, day: plan.day, seriesId: task.seriesId,
          onTime: !!task.completedAt && instant(task.completedAt) <= instant(commitment.dueAt) }]
      })
    })
}

export function recurringDeadlines(data: Workspace, from: string, to: string) {
  const misses = observedDeadlines(data, from, to).filter((entry) => !entry.onTime && entry.seriesId)
  return [...groupBy(misses, (entry) => entry.seriesId).entries()].map(([seriesId, entries]) => ({
    seriesId, title: entries.at(-1)!.title, days: new Set(entries.map((item) => item.day)).size,
  })).filter((entry) => entry.days >= 2).sort((a, b) => b.days - a.days).slice(0, 3)
}

export function windows(cells: ReturnType<typeof heatmap>['cells'], sample: number) {
  if (sample < 7) return null
  const groups = Array.from({ length: 8 }, (_, index) => {
    let due = 0
    let adhered = 0
    for (const row of cells) for (const cell of row.slice(index * 3, index * 3 + 3)) {
      due += cell.due
      adhered += cell.adhered
    }
    return { hour: index * 3, due, adhered, rate: due ? adhered / due : 0 }
  }).filter((entry) => entry.due >= 5).sort((a, b) => b.rate - a.rate)
  if (groups.length < 2 || groups[0].rate === groups.at(-1)?.rate) return null
  return { best: groups[0], worst: groups.at(-1)! }
}

export const lastWeek = (today: string) => [addDays(today, -7), addDays(today, -1)] as const
