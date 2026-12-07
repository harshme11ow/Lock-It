import { addDays, atLocal, daysApart, localDay, weekday } from './calendar'
import { blankTask, instant, iso, newId, stableId, taskInputSchema, type Plan, type Task, type TaskInput, type TaskState, type Workspace } from './model'
import { recordScores } from './scoring'

export interface TaskRepository {
  list(day: string): Task[]
  save(input: TaskInput, id?: string): Promise<void>
}

export function planDay(workspace: Workspace, day: string, now: number, kind: Plan['kind'], reason = '') {
  const prefs = workspace.preferences
  if (!prefs) throw new Error('Set up your workspace before planning.')
  const previous = workspace.plans.find((plan) => plan.day === day)
  if (previous && (previous.kind !== 'committed' || kind !== 'rest')) throw new Error('There is already a plan for this date.')
  const close = previous ? instant(previous.closedAt) : atLocal(addDays(day, 1), '00:00', prefs.zone)
  if (now >= close) throw new Error('Commitments cannot be locked after the day ends.')
  const tasks = workspace.tasks.filter((task) => task.day === day && task.scored && !task.deletedAt
    && !['Excused', 'Cancelled', 'Rescheduled'].includes(task.status))
  const commitments = kind === 'rest' ? [] : tasks.map((task) => ({
    taskId: task.id, title: task.title, dueAt: iso(task.due ? atLocal(day, task.due, prefs.zone) : close - 1),
    checkTimes: [...new Set([task.checkpoint, task.deadlineCheck ? task.due : null])]
      .filter((time): time is string => time !== null).map((time) => iso(atLocal(day, time, prefs.zone))),
  }))
  if (previous) { previous.kind = 'rest'; previous.reason = reason.trim() }
  else workspace.plans.push({
      day, zone: prefs.zone, committedAt: iso(now), closedAt: iso(close), kind, reason: reason.trim(),
      commitments, penalty: prefs.penalty, penaltyCap: prefs.penaltyCap, grace: prefs.schedule.grace,
      schedule: structuredClone(prefs.schedule),
    })
  if (kind === 'rest') {
    for (const check of workspace.checks.filter((entry) => entry.day === day && entry.status === 'pending')) {
      check.status = 'dismissed'
      check.answeredAt = iso(now)
    }
  }
  recordScores(workspace, now, { reason: kind === 'rest' ? 'Rest day recorded' : 'Daily plan locked' })
}

export function saveTask(workspace: Workspace, input: TaskInput, now: number, existingId?: string, seriesId?: string, occurrenceId?: string): Task {
  const clean = taskInputSchema.parse(input)
  const before = workspace.tasks.find((task) => task.id === existingId)
  if (existingId && (!before || before.deletedAt)) throw new Error('This task is no longer available.')
  const moved = before && before.day !== clean.day
  if (moved) {
    if (before.recurrence !== 'none' && workspace.tasks.some((task) => task.id !== before.id
      && task.seriesId === before.seriesId && task.day === clean.day && !task.deletedAt)) {
      throw new Error('This recurring task already has an occurrence on that date.')
    }
    updateTask(workspace, before.id, 'Rescheduled', now, 'Moved to ' + clean.day)
    return saveTask(workspace, clean, now, undefined, before.seriesId ?? undefined)
  }
  const id = existingId ?? occurrenceId ?? newId()
  const task: Task = {
    ...clean, id, status: before?.status ?? 'Planned', completedAt: before?.completedAt ?? null,
    completionNotes: before?.completionNotes ?? '', deletedAt: null, order: before?.order ?? now,
    seriesId: clean.recurrence === 'none' ? null : seriesId ?? before?.seriesId ?? id,
  }
  persistTask(workspace, before ?? null, task, now, before ? 'updated' : 'created', '', occurrenceId)
  return task
}

function persistTask(workspace: Workspace, before: Task | null, after: Task, now: number, kind: Workspace['taskEvents'][number]['kind'], reason: string, eventId: string = newId()) {
  const index = workspace.tasks.findIndex((task) => task.id === after.id)
  if (index < 0) workspace.tasks.push(after)
  else workspace.tasks[index] = after
  workspace.taskEvents.push({ id: eventId, taskId: after.id, at: iso(now), kind, before, after, reason })
}

export function updateTask(workspace: Workspace, id: string, status: TaskState, now: number, reason = '', remove = false) {
  const before = workspace.tasks.find((task) => task.id === id && !task.deletedAt)
  if (!before) throw new Error('This task is no longer available.')
  if (status === 'Excused' && !reason.trim()) throw new Error('Enter a reason for excusing this commitment.')
  const kinds = { Planned: 'reopened', 'In progress': 'updated', Completed: 'completed',
    Rescheduled: 'rescheduled', Excused: 'excused', Cancelled: 'cancelled' } as const
  const task: Task = { ...before, status: remove && before.status === 'Completed' ? 'Completed' : status,
    completedAt: remove ? before.completedAt : status === 'Completed' ? before.completedAt ?? iso(now) : null,
    completionNotes: remove ? before.completionNotes : status === 'Completed' ? reason : '', deletedAt: remove ? iso(now) : null }
  persistTask(workspace, before, task, now, remove ? 'deleted' : kinds[status], reason)
  recordScores(workspace, now, { reason: 'Task ' + (remove ? 'removed' : status.toLowerCase()) + ': ' + task.title, taskId: id })
  return task
}

export function moveTask(workspace: Workspace, dragged: string, target: string, now: number) {
  const selected = workspace.tasks.find((task) => task.id === dragged)
  if (!selected || dragged === target) return
  const tasks = workspace.tasks.filter((task) => task.day === selected.day && !task.deletedAt).sort((a, b) => a.order - b.order)
  const index = tasks.findIndex((task) => task.id === target)
  if (index < 0) return
  tasks.splice(tasks.indexOf(selected), 1)
  tasks.splice(index, 0, selected)
  for (const [order, task] of tasks.entries()) {
    if (task.order !== order) persistTask(workspace, task, { ...task, order }, now, 'updated', 'Reordered in planner')
  }
}

export function expandRecurring(workspace: Workspace, through: string, now: number) {
  if (!workspace.preferences) return
  const today = localDay(now, workspace.preferences.zone)
  const series = new Map<string, Task>()
  for (const task of workspace.tasks) {
    if (!task.seriesId) continue
    const previous = series.get(task.seriesId)
    if (!previous || task.day > previous.day) series.set(task.seriesId, task)
  }
  for (const [id, origin] of series) {
    if (origin.recurrence === 'none' || origin.deletedAt || origin.day >= through) continue
    const oldest = addDays(today, -7)
    let day = origin.day < oldest ? oldest : addDays(origin.day, 1)
    for (; day <= through; day = addDays(day, 1)) {
      if (origin.recurrence === 'weekdays' && [0, 6].includes(weekday(day))) continue
      if (origin.recurrence === 'weekly' && daysApart(origin.day, day) % 7 !== 0) continue
      if (workspace.tasks.some((item) => item.seriesId === id && item.day === day)) continue
      const input = { ...origin, day, subtasks: origin.subtasks.map((item) => ({ ...item, done: false })) }
      saveTask(workspace, input, atLocal(day, '00:00', workspace.preferences.zone), undefined, id, stableId(id, day))
    }
  }
}

export function taskDisplayStatus(task: Task, workspace: Workspace, now: number): TaskState | 'Overdue' {
  if (!['Planned', 'In progress'].includes(task.status) || !workspace.preferences) return task.status
  const prefs = workspace.preferences
  const snapshot = workspace.plans.find((plan) => plan.day === task.day)?.commitments.find((item) => item.taskId === task.id)
  const due = snapshot ? instant(snapshot.dueAt) : task.due
    ? atLocal(task.day, task.due, prefs.zone) : atLocal(addDays(task.day, 1), '00:00', prefs.zone)
  return now >= due ? 'Overdue' : task.status
}

export function templateInput(workspace: Workspace, day: string, templateId?: string) {
  const template = workspace.templates.find((item) => item.id === templateId)
  return template ? { ...template.task, day } : blankTask(day, workspace.preferences?.defaultScored ?? true)
}
