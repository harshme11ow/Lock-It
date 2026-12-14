import { expect, it } from 'vitest'
import { atLocal } from '../domain/calendar'
import { evaluateRules } from '../domain/checkInCoach'
import { coachContext, rememberObservation } from '../domain/coachContext'
import { beginChatCorrection, canExplainReply, checkInChat, parseCheckInTime, replyToCheckIn, restartCheckInChat } from '../domain/checkInConversation'
import { openCheck } from '../domain/checkins'
import { blankTask, defaultPreferences, emptyWorkspace, iso, tones, workspaceSchema, type Answers } from '../domain/model'
import { saveTask } from '../domain/tasks'

const zone = 'America/New_York'
const day = '2026-12-07'
const now = atLocal(day, '10:00', zone)

function fixture() {
  const data = { ...emptyWorkspace(), preferences: { ...defaultPreferences(), name: 'Test', zone } }
  const task = saveTask(data, { ...blankTask(day, true), title: 'Practice circuits' }, now)
  const id = openCheck(data, now, task.id)
  return { data, id, task }
}

it('persists vague chat replies and asks only the missing follow-up after reopening', () => {
  const { data, id } = fixture()
  replyToCheckIn(data, id, 'I finished', now)
  replyToCheckIn(data, id, 'Yeah I did it.', now)
  const restored = workspaceSchema.parse(JSON.parse(JSON.stringify(data)))
  const check = restored.checks[0]
  expect(check.status).toBe('clarify')
  expect(check.clarificationAt).toBe(iso(now))
  expect(checkInChat(check, data.preferences).messages.at(-1)?.text).toMatch(/^Could you clarify/)
  replyToCheckIn(restored, id, 'Solved three equations', now)
  expect(check.chat?.prompt).toBe('result')
  replyToCheckIn(restored, id, 'Verified each branch current', now)
  replyToCheckIn(restored, id, 'Review mesh analysis', now)
  expect(restored.checks[0].chat?.prompt).toBe('task')
  expect(restored.tasks[0].completedAt).toBeNull()
  replyToCheckIn(restored, id, 'Yes, please', now)
  expect(restored.tasks[0].completedAt).toBe(iso(now))
  expect(restored.responses).toHaveLength(1)
  expect(restored.checks[0]).toMatchObject({ status: 'submitted', answeredAt: iso(now) })
})

it('accepts relative and exact chat times in the workspace timezone', () => {
  expect(parseCheckInTime('tomorrow at 9 a.m.', now, zone)).toBe('2026-12-08T14:00:00.000Z')
  expect(parseCheckInTime('in 30 minutes', now, zone)).toBe('2026-12-07T15:30:00.000Z')
  expect(parseCheckInTime('2026-12-08 17:30', now, zone)).toBe('2026-12-08T22:30:00.000Z')
  expect(parseCheckInTime('9 am', now, zone)).toBeNull()
  expect(parseCheckInTime('some time later', now, zone)).toBeNull()
})

it('allows an explanation for a vague reply and restores the transcript when a correction is cancelled', () => {
  const { data, id } = fixture()
  replyToCheckIn(data, id, 'Completed', now)
  replyToCheckIn(data, id, 'Done', now)
  const check = data.checks[0]
  expect(canExplainReply(check, check.chat!)).toBe(true)
  beginChatCorrection(data, id)
  replyToCheckIn(data, id, 'Reviewed in person with my lab partner', now)
  replyToCheckIn(data, id, 'Verified the expected current', now)
  replyToCheckIn(data, id, 'Review mesh analysis', now)
  replyToCheckIn(data, id, 'No', now)
  expect(check.overrideReason).toBe('Reviewed in person with my lab partner')
  const messages = structuredClone(check.chat?.messages)
  beginChatCorrection(data, id)
  replyToCheckIn(data, id, 'I want to correct the outcome', now)
  restartCheckInChat(data, id)
  expect(check.chat?.messages).toEqual(messages)
  expect(check.status).toBe('submitted')
  expect(data.responses).toHaveLength(1)
})

const recoveryAnswers: Answers = {
  outcome: 'Missed', detail: 'The lab network blocked access to the readings.', result: 'Nothing',
  next: 'Draft the methods section', when: iso(now + 60_000),
}

it.each([
  ['detail', 'Got busy'], ['detail', 'ran out of time'], ['detail', 'yeah, some progress'],
  ['detail', 'busy busy'], ['detail', '12 34'], ['result', 'It went well'],
  ['next', 'I will try to finish it tomorrow'], ['next', 'at 3:30 pm'],
  ['next', 'try harder'], ['next', 'work on the task tonight'], ['when', 'later'],
] as const)('asks for clarification on generic %s input %j', (field, answer) => {
  const feedback = evaluateRules({ ...recoveryAnswers, [field]: answer }, defaultPreferences())
  expect(feedback).toMatchObject({ assessment: 'clarify', needsClarification: true })
  expect(feedback.missingInformation).toHaveLength(1)
})

it.each([
  ['Missed', 'Access denied', 'None', 'Email the lab coordinator'],
  ['Rescheduled', 'Connector arrives tomorrow', 'Wiring still open', 'Label test points'],
  ['Partial', 'Drafted two sections', 'Missing the measurements', 'Import measurement table'],
  ['In progress', 'Checking branch currents', 'Two checks remain', 'Verify branch B'],
  ['Completed', 'Verified both readings', 'Found one reversed lead', 'Document polarity'],
] as const)('accepts specific and concise %s input', (outcome, detail, result, next) => {
  expect(evaluateRules({ ...recoveryAnswers, outcome, detail, result, next }, defaultPreferences()).assessment).toBe('sufficient')
})

it('distinguishes a result from a repeated progress report', () => {
  const result = evaluateRules({ ...recoveryAnswers, result: recoveryAnswers.detail.toUpperCase() }, defaultPreferences())
  expect(result.dimensions.concreteOutcome).toBe(false)
  expect(result.missingInformation).toHaveLength(1)
})

it('adapts to commitments and previous check-ins, and uses explicitly provided result and time', () => {
  const { data, id, task } = fixture()
  task.criteria = 'Verify both branch currents'
  const current = data.checks[0]
  data.checks.push({ ...current, id: 'previous', at: iso(now - 60_000), status: 'submitted', answeredAt: iso(now - 60_000),
    answers: { ...recoveryAnswers, outcome: 'Partial' } })
  data.checks.push({ ...current, id: 'other-task', taskId: 'unrelated', at: iso(now - 30_000), status: 'submitted',
    answers: { ...recoveryAnswers, outcome: 'Completed' } })
  expect(coachContext(data, current).previousCheckIns).toEqual([{ day, outcome: 'Partial' }])
  const partial = replyToCheckIn(data, id, 'Partial', now)
  expect(partial?.messages.at(-1)?.text).toContain('“Practice circuits” since your last check-in')
  const next = replyToCheckIn(data, id, 'Verified branch A; remaining: branch B still unchecked', now)
  expect(next?.prompt).toBe('next')
  const finished = replyToCheckIn(data, id, 'Verify branch B; start: in 20 minutes', now)
  expect(finished?.prompt).toBe('finished')
  expect(finished?.answers).toMatchObject({ result: 'branch B still unchecked', next: 'Verify branch B', when: iso(now + 20 * 60_000) })
  expect(task.completedAt).toBeNull()
  expect(data.recovery).toHaveLength(0)
})

it('asks about the completion criterion and shifts to an example if clarification repeats', () => {
  const { data, id, task } = fixture()
  task.criteria = 'Verify both branch currents'
  replyToCheckIn(data, id, 'Completed: solved two circuits', now)
  const chat = data.checks[0].chat!
  expect(chat.messages.at(-1)?.text).toContain('Verify both branch currents')
  replyToCheckIn(data, id, 'Good', now)
  const first = chat.messages.at(-1)?.text
  replyToCheckIn(data, id, 'Fine', now)
  expect(chat.messages.at(-1)?.text).not.toBe(first)
  expect(chat.messages.at(-1)?.text).toContain('observable detail')
})

it('uses an existing same-task recovery to guide the next step without creating another action', () => {
  const { data, id, task } = fixture()
  data.recovery.push({ id: 'existing', checkId: 'previous', taskId: task.id, obstacle: 'Access denied', achievable: true,
    action: 'Ask for access', start: iso(now - 60_000), due: iso(now + 60_000), completedAt: null })
  replyToCheckIn(data, id, 'Missed: The lab drive denied access', now)
  const chat = replyToCheckIn(data, id, 'Nothing', now)
  expect(chat?.messages.at(-1)?.text).toContain('Ask for access')
  replyToCheckIn(data, id, 'Draft the methods section; start: later', now)
  expect(chat?.prompt).toBe('when')
  replyToCheckIn(data, id, 'In 20 minutes', now)
  expect(chat?.messages.at(-1)?.text).toContain('identify who can grant it')
  expect(data.recovery).toHaveLength(1)
})

it('caps opt-in observations, projects distinct recent signals, and excludes future events', () => {
  const { data } = fixture()
  data.preferences.ai.memory = true
  rememberObservation(data, 'old', 'Check-in clarification', '2026-10-01', now - 90 * 86_400_000)
  for (let index = 0; index < 105; index += 1) {
    rememberObservation(data, String(index), 'Check-in clarification', day, now - 200 + index)
  }
  rememberObservation(data, 'future', 'Check-in clarification', '2026-12-08', now + 86_400_000)
  expect(data.coachMemory).toHaveLength(100)
  expect(coachContext(data, data.checks[0]).observations).toEqual([{ day, kind: 'Check-in clarification' }])
  data.preferences.ai.memory = false
  expect(coachContext(data, data.checks[0]).observations).toEqual([])
})

it('varies the five intensities and seven tones without changing adequacy', () => {
  const prefs = defaultPreferences()
  const voices = tones.map((tone) => evaluateRules(recoveryAnswers, { ...prefs, tone }))
  const levels = [1, 2, 3, 4, 5].map((intensity) => evaluateRules(recoveryAnswers, { ...prefs, intensity }))
  expect(new Set(voices.map(({ feedback }) => feedback)).size).toBe(7)
  expect(new Set(levels.map(({ feedback }) => feedback)).size).toBe(5)
  expect([...voices, ...levels].every(({ assessment }) => assessment === 'sufficient')).toBe(true)
})
