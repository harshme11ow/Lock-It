import { z } from 'zod'
import { emptyReinforcement, reinforcementSchema } from './reinforcementModel'
import { piStateSchema } from './piState'

export const categories = ['Academics', 'Career', 'Personal projects', 'Work', 'Fitness', 'Household', 'Relationships', 'Personal development'] as const
export const priorities = ['Low', 'Normal', 'High'] as const
export const taskStates = ['Planned', 'In progress', 'Completed', 'Rescheduled', 'Excused', 'Cancelled'] as const
export const outcomes = ['Completed', 'Partial', 'In progress', 'Missed', 'Rescheduled'] as const
export const tones = ['Encouraging', 'Gentle Coach', 'Professional', 'Direct', 'Tough Love', 'Blunt', 'Analytical'] as const
export const dayKey = z.iso.date()
export const timestamp = z.iso.datetime()
export const clockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
export const timezone = z.string().refine((name) => {
  try { new Intl.DateTimeFormat('en', { timeZone: name }); return true } catch { return false }
}, 'Enter a valid IANA timezone')
const id = z.uuid()
const shortText = z.string().trim().min(1).max(150)
const notes = z.string().trim().max(4000)
const duration = z.number().int().min(1).max(1440)

export const scheduleSchema = z.object({
  mode: z.enum(['interval', 'fixed', 'tasks']),
  interval: z.number().int().min(15).max(720),
  times: z.array(clockTime).max(32),
  wake: clockTime, sleep: clockTime,
  weekdays: z.array(z.number().int().min(0).max(6)),
  overrides: z.record(z.string(), z.object({ wake: clockTime, sleep: clockTime })).default({}),
  pauseUntil: timestamp.nullable(),
  grace: z.number().int().min(5).max(720),
})

export const preferencesSchema = z.object({
  name: shortText, zone: timezone, schedule: scheduleSchema,
  planning: clockTime, notifications: z.boolean(), tray: z.boolean(), quickAdd: z.boolean().default(false),
  tone: z.enum(tones), intensity: z.number().int().min(1).max(5),
  penalty: z.number().int().min(0).max(100), penaltyCap: z.number().int().min(0).max(100),
  defaultScored: z.boolean(), timeFormat: z.enum(['system', '12h', '24h']),
  dateFormat: z.enum(['long', 'short']).default('long'), lowMotion: z.boolean().default(false),
  piSetup: z.enum(['off', 'new', 'review']).default('off'),
  ai: z.object({ provider: z.enum(['rules', 'ollama']), url: z.url(), model: z.string().trim().max(150), localOnly: z.boolean(), memory: z.boolean().default(false) }),
})

export const taskInputSchema = z.object({
  title: shortText, description: notes, criteria: notes, category: shortText,
  priority: z.enum(priorities), day: dayKey, start: clockTime.nullable(), due: clockTime.nullable(),
  estimate: duration, scored: z.boolean(), checkpoint: clockTime.nullable(), deadlineCheck: z.boolean(),
  subtasks: z.array(z.object({ title: shortText, done: z.boolean() })).max(40),
  recurrence: z.enum(['none', 'daily', 'weekdays', 'weekly']),
}).refine((task) => !task.start || !task.due || task.start <= task.due, {
  path: ['due'], message: 'Due time must be at or after start time.',
})

export const taskSchema = z.object({
  ...taskInputSchema.shape, id, status: z.enum(taskStates), completedAt: timestamp.nullable(),
  completionNotes: notes, deletedAt: timestamp.nullable(), order: z.number(), seriesId: id.nullable(),
})
const commitmentSchema = z.object({ taskId: id, title: shortText, dueAt: timestamp,
  checkTimes: z.array(timestamp).max(2).optional(),
})
const planSchema = z.object({
  day: dayKey, zone: timezone, closedAt: timestamp, committedAt: timestamp,
  kind: z.enum(['committed', 'rest']), reason: notes, commitments: z.array(commitmentSchema),
  penalty: z.number(), penaltyCap: z.number(), grace: z.number().int().default(30),
  schedule: scheduleSchema.optional(),
})
const taskEventSchema = z.object({
  id, taskId: id, at: timestamp, kind: z.enum(['created', 'updated', 'completed', 'rescheduled', 'excused', 'cancelled', 'deleted', 'reopened']),
  before: taskSchema.nullable(), after: taskSchema, reason: notes,
})
export const answersSchema = z.object({ outcome: z.enum(outcomes), detail: notes, result: notes, next: notes, when: z.union([timestamp, z.literal('')]) })
const checkInChatSchema = z.object({
  prompt: z.enum(['outcome', 'detail', 'result', 'next', 'when', 'task', 'correction', 'explanation', 'finished']),
  resumeAfter: z.enum(['detail', 'result', 'next']).optional(),
  correctionStartedAt: z.number().int().positive().optional(),
  answers: answersSchema,
  correction: notes,
  messages: z.array(z.object({
    id: z.number().int().nonnegative(),
    speaker: z.enum(['coach', 'user']),
    text: z.string().min(1).max(4000),
  })).min(1).max(80),
})
const checkSchema = z.object({
  id: z.string().min(1), day: dayKey, taskId: id.nullable(), recoveryId: id.nullable(),
  at: timestamp, originalAt: timestamp, required: z.boolean(), eligible: z.boolean(), grace: z.number().int().default(30),
  status: z.enum(['pending', 'clarify', 'submitted', 'dismissed']), answeredAt: timestamp.nullable(),
  firstResponseAt: timestamp.nullable(), clarificationAt: timestamp.nullable().default(null),
  recoveredAt: timestamp.nullable().default(null), servedAt: timestamp.nullable().default(null),
  answers: answersSchema.nullable(), followUp: notes, overrideReason: notes,
  chat: checkInChatSchema.optional(),
})
const responseSchema = z.object({ id, checkId: z.string().min(1), at: timestamp, answers: answersSchema, review: notes })
export const recoverySchema = z.object({
  id, taskId: id.nullable(), checkId: z.string().min(1), obstacle: notes,
  achievable: z.boolean(), action: shortText, start: timestamp, due: timestamp, completedAt: timestamp.nullable(),
})
const scoreEventSchema = z.object({
  id: z.string().min(1).max(250), day: dayKey, at: timestamp, before: z.number().nullable(), after: z.number().nullable(),
  cause: notes, taskId: id.nullable(), checkId: z.string().nullable(), version: z.number(),
})
const scoreSchema = z.object({
  day: dayKey, value: z.number().nullable(), finalAt: timestamp.nullable(), completed: z.number(),
  missed: z.number(), committed: z.number(), penalty: z.number(), kind: z.enum(['unplanned', 'rest', 'unrated', 'scored']),
})
const correctionSchema = z.object({ id, day: dayKey, taskId: id, at: timestamp, reason: notes })
const templateSchema = z.object({ id, name: shortText, task: taskInputSchema })
const sessionSchema = z.object({
  id, taskId: id.nullable(), mode: z.enum(['Pomodoro', 'Countdown', 'Stopwatch']),
  startedAt: timestamp, resumedAt: timestamp.nullable(), elapsed: z.number().min(0),
  target: z.number().int().min(0), endedAt: timestamp.nullable(), reflection: notes,
})
export const wellnessKinds = ['Meal', 'Hydration', 'Workout', 'Sleep', 'Rest day'] as const
export const wellnessSchema = z.object({
  id, at: timestamp, kind: z.enum(wellnessKinds), title: shortText, notes,
  amount: z.number().min(0).max(20000), energy: z.number().int().min(0).max(5),
  sets: z.number().int().min(0).max(100), reps: z.number().int().min(0).max(1000), resistance: z.string().trim().max(100),
})
const notificationSchema = z.object({
  id: z.string().min(1), at: timestamp, group: z.string(), title: shortText, body: notes,
  path: z.string().startsWith('/'), read: z.boolean(),
})
const debriefSchema = z.object({ day: dayKey, wins: notes, improve: notes, tomorrow: notes, summary: notes })
const syncEventSchema = z.object({ id, recordId: id, base: z.number().int().min(0), version: z.number().int().min(0), at: timestamp, record: taskSchema, account: id })
const syncConflictSchema = z.object({ recordId: id, version: z.number().int().min(1), remote: taskSchema, account: id })
const goalOutboxSchema = z.object({ id, goalId: id, account: id, reported: timestamp, error: notes })
export const memoryKinds = ['Deadline follow-through', 'Recovery follow-through', 'Check-in clarification'] as const
const coachObservationSchema = z.object({
  id: z.string().min(1).max(250), kind: z.enum(memoryKinds), day: dayKey, at: timestamp,
})

export const workspaceSchema = z.object({
  version: z.literal(1), preferences: preferencesSchema.nullable(),
  tasks: z.array(taskSchema), taskEvents: z.array(taskEventSchema), templates: z.array(templateSchema), plans: z.array(planSchema),
  checks: z.array(checkSchema), responses: z.array(responseSchema), recovery: z.array(recoverySchema),
  scores: z.array(scoreSchema), scoreEvents: z.array(scoreEventSchema), scoreCorrections: z.array(correctionSchema).default([]), sessions: z.array(sessionSchema),
  wellness: z.array(wellnessSchema), notifications: z.array(notificationSchema), debriefs: z.array(debriefSchema),
  sync: z.array(syncEventSchema), conflicts: z.array(syncConflictSchema), syncAccount: id.nullable(),
  goalOutbox: z.array(goalOutboxSchema).default([]),
  schedulerObservedAt: timestamp.nullable().default(null),
  coachMemory: z.array(coachObservationSchema).max(100).default([]),
  piSync: piStateSchema.nullable().default(null),
  reinforcement: reinforcementSchema,
})
export type Workspace = z.infer<typeof workspaceSchema>
export type Preferences = z.infer<typeof preferencesSchema>
export type Task = z.infer<typeof taskSchema>
export type TaskInput = z.infer<typeof taskInputSchema>
export type TaskState = typeof taskStates[number]
export type Plan = z.infer<typeof planSchema>
export type Check = z.infer<typeof checkSchema>
export type CheckInChatState = z.infer<typeof checkInChatSchema>
export type Answers = z.infer<typeof answersSchema>
export type DailyScore = z.infer<typeof scoreSchema>
export type FocusSession = z.infer<typeof sessionSchema>
export type WellnessEntry = z.infer<typeof wellnessSchema>
export type Recovery = z.infer<typeof recoverySchema>
export type SyncEvent = z.infer<typeof syncEventSchema>
export type CoachObservation = z.infer<typeof coachObservationSchema>

export const newId = () => crypto.randomUUID()
export function stableId(namespace: string, value: string) {
  const bytes = new TextEncoder().encode(namespace + '\0' + value)
  const fold = (seed: bigint) => {
    let hash = seed
    for (const byte of bytes) hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 1099511628211n)
    return hash.toString(16).padStart(16, '0')
  }
  const raw = fold(14695981039346656037n) + fold(7809847782465536322n)
  return raw.slice(0, 8) + '-' + raw.slice(8, 12) + '-8' + raw.slice(13, 16) + '-8' + raw.slice(17, 20) + '-' + raw.slice(20)
}
export const iso = (ms: number) => new Date(ms).toISOString()
export const instant = (value: string) => Date.parse(value)
export const defaultPreferences = (): Preferences => ({
  name: '', zone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  schedule: { mode: 'interval', interval: 120, times: [], wake: '08:00', sleep: '22:00',
    weekdays: [0, 1, 2, 3, 4, 5, 6], overrides: {}, pauseUntil: null, grace: 30 },
  planning: '08:30', notifications: false, tray: false, quickAdd: false, tone: 'Professional', intensity: 3,
  penalty: 2, penaltyCap: 10, defaultScored: true, timeFormat: 'system', dateFormat: 'long', lowMotion: false,
  piSetup: 'off',
  ai: { provider: 'rules', url: 'http://127.0.0.1:11434', model: '', localOnly: true, memory: false },
})
export const emptyWorkspace = (): Workspace => ({
  version: 1, preferences: null, tasks: [], taskEvents: [], templates: [], plans: [], checks: [],
  responses: [], recovery: [], scores: [], scoreEvents: [], scoreCorrections: [], sessions: [], wellness: [],
  notifications: [], debriefs: [], sync: [], conflicts: [], syncAccount: null,
  goalOutbox: [], schedulerObservedAt: null, coachMemory: [], piSync: null, reinforcement: emptyReinforcement(),
})
export const blankTask = (day: string, scored: boolean): TaskInput => ({
  day, scored, title: '', description: '', criteria: '', category: categories[0], priority: 'Normal',
  start: null, due: null, estimate: 30, subtasks: [], recurrence: 'none', checkpoint: null, deadlineCheck: false,
})
