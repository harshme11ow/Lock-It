import { addDays, atLocal, localDay } from './calendar'
import { blankTask, defaultPreferences, emptyWorkspace, iso, newId } from './model'
import { saveTask, planDay, updateTask } from './tasks'
import { makeCheck } from './scheduling'
import { recordScores } from './scoring'

export function demoWorkspace(clock: number) {
  const data = emptyWorkspace()
  data.preferences = { ...defaultPreferences(), name: 'Alex' }
  const prefs = data.preferences
  const today = localDay(clock, prefs.zone)
  const at = (time: string, day = today) => atLocal(day, time, prefs.zone)
  const demoNow = at('13:20')
  const specs = [
    ['Review circuit analysis', 'Academics', '09:00', 45, 'Completed'],
    ['Send internship follow-up', 'Career', '10:30', 20, 'Completed'],
    ['Draft portfolio case study', 'Personal projects', '12:15', 60, 'Overdue'],
    ['Work through practice set', 'Academics', '14:00', 50, 'In progress'],
    ['Strength training', 'Fitness', '17:30', 40, 'Planned'],
  ] as const
  const tasks = specs.map(([title, category, due, estimate], index) => saveTask(data, {
    ...blankTask(today, true), title, category, due, estimate, priority: index === 2 ? 'High' : 'Normal',
    criteria: 'Finish the planned work and record a concrete result.',
  }, at('08:00') + index))
  planDay(data, today, at('08:10'), 'committed')
  updateTask(data, tasks[0].id, 'Completed', at('08:55'), 'Reviewed nodal analysis and solved four practice circuits.')
  updateTask(data, tasks[1].id, 'Completed', at('10:18'), 'Sent a follow-up with the updated project link.')
  recordScores(data, at('12:15'))
  updateTask(data, tasks[3].id, 'In progress', at('12:55'))
  for (const [time, taskIndex, detail, result, next] of [
    ['10:00', 0, 'Solved four nodal circuits', 'Verified the branch currents', 'Practice mesh analysis'],
    ['12:00', 1, 'Sent an internship follow-up', 'Included the current portfolio link', 'Draft the case study'],
  ] as const) {
    const check = makeCheck('demo:' + time, at(time), today, { taskId: tasks[taskIndex].id, required: true, eligible: true })
    const answers = { outcome: 'Completed' as const, detail, result, next, when: '' as const }
    check.status = 'submitted'
    check.answers = answers
    check.answeredAt = iso(at(time))
    check.firstResponseAt = check.answeredAt
    data.checks.push(check)
    data.responses.push({ id: newId(), checkId: check.id, at: check.answeredAt, answers, review: '' })
  }
  data.checks.push(makeCheck('demo-next', at('14:00'), today, { taskId: tasks[3].id, required: true }))
  data.sessions.push({ id: newId(), taskId: tasks[0].id, mode: 'Pomodoro', startedAt: iso(at('08:10')),
    resumedAt: null, elapsed: 45 * 60_000, target: 45 * 60_000, endedAt: iso(at('08:55')), reflection: 'Reviewed four circuits.' })
  for (let ago = 7; ago > 0; ago -= 1) {
    const day = addDays(today, -ago)
    const missed = [0, 1, 0, 2, 0, 1, 0][ago - 1]
    data.scores.push({ day, value: 100 - missed * 20, finalAt: iso(at('00:00', addDays(day, 1))),
      completed: 5 - missed, missed, committed: 5, penalty: 0, kind: 'scored' })
    data.wellness.push({ id: newId(), at: iso(at('08:00', day)), kind: 'Sleep', title: 'Sleep',
      notes: '', amount: [7.2, 8, 6.7, 7.5, 7.1, 8, 7.8][ago - 1], energy: 4, sets: 0, reps: 0, resistance: '' })
  }
  data.notifications.push({ id: 'demo-notice', at: iso(at('12:15')), group: 'Tasks', title: 'Portfolio task is overdue',
    body: 'Record a short recovery action to get it moving again.', path: '/check-ins', read: false })
  return { data, now: demoNow }
}
