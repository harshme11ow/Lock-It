import { expect, it } from 'vitest'
import { atLocal } from '../domain/calendar'
import { beginChatCorrection, canExplainReply, checkInChat, parseCheckInTime, replyToCheckIn, restartCheckInChat } from '../domain/checkInConversation'
import { openCheck } from '../domain/checkins'
import { blankTask, defaultPreferences, emptyWorkspace, iso, workspaceSchema } from '../domain/model'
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
