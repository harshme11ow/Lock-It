import { z } from 'zod'

const id = z.uuid()
const stamp = z.iso.datetime()
const day = z.iso.date()
const time = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/)
const title = z.string().trim().min(1).max(150)
const notes = z.string().trim().max(2000)
const rating = z.number().int().min(0).max(10).nullable()
const weekdays = z.array(z.number().int().min(0).max(6)).max(7)
const uniqueRecords = <T extends z.ZodType<{ id: string }>>(schema: T) =>
  z.array(schema).refine((rows) => new Set(rows.map(({ id }) => id)).size === rows.length, 'Duplicate record IDs')

export const triggerKinds = ['time', 'startup', 'login', 'resume', 'task-completed', 'focus-begin', 'focus-end',
  'routine-begin', 'routine-end', 'check-in', 'reported', 'foreground', 'manual'] as const
export const reviewKinds = ['morning', 'midday', 'evening', 'weekly'] as const
export const failureGroups = {
  Awareness: ['Genuinely forgot', 'Remembered too late', 'Did not notice reminder', 'Reminder arrived at the wrong time', 'Became accustomed to reminder'],
  Execution: ['Remembered but ignored the intention', 'Chose immediate gratification', 'Felt overwhelmed', 'Task appeared too difficult', 'Procrastinated', 'Experienced excessive friction'],
  Context: ['Exhaustion or insufficient recovery', 'Unexpected interruption', 'Schedule conflict', 'Illness', 'Changed priorities', 'Intention no longer applicable'],
  Other: ['Custom explanation', 'Unknown', 'Prefer not to answer'],
} as const
const failures = [...failureGroups.Awareness, ...failureGroups.Execution, ...failureGroups.Context, ...failureGroups.Other] as const
export const categories = ['Physical effort', 'Cognitive effort', 'Low-stimulation tolerance',
  'Social discomfort', 'Volitional effort and task initiation'] as const
export const levels = ['Beginner', 'Intermediate', 'Advanced'] as const
export const phases = ['Baseline', 'Foundation', 'Impulse control', 'Effort endurance', 'Consistency', 'Integration'] as const

export const directiveSchema = z.object({
  id, title, description: notes, explanation: notes, reason: notes, goals: notes, habits: notes,
  priority: z.number().int().min(1).max(3), active: z.boolean(), order: z.number().int(),
  icon: z.string().trim().max(20), createdAt: stamp, updatedAt: stamp,
  reminders: z.boolean(), pinned: z.boolean(), reviewDay: day.nullable(), archivedAt: stamp.nullable(),
})
export const intentionSchema = z.object({
  id, directiveId: id.nullable(), trigger: z.enum(triggerKinds), situation: title,
  action: title, minimum: notes, reason: notes, time, days: weekdays, active: z.boolean(),
  reminder: z.boolean(), taskId: id.nullable(), habit: notes, createdAt: stamp, updatedAt: stamp,
})
export const opportunitySchema = z.object({
  id, intentionId: id.nullable(), review: z.enum(reviewKinds).nullable(), day,
  source: z.enum([...triggerKinds, 'review', 'behavior']), dueAt: stamp, expiresAt: stamp,
  status: z.enum(['scheduled', 'acknowledged', 'snoozed', 'dismissed', 'expired', 'reported']),
  snoozeUntil: stamp.nullable(), acknowledgedAt: stamp.nullable(), dismissedAt: stamp.nullable(),
  startedAt: stamp.nullable(), reportedAt: stamp.nullable(), eligible: z.boolean(),
  awareness: z.enum(['unknown', 'timely', 'late', 'forgot']),
  execution: z.enum(['unknown', 'completed', 'partial', 'not-completed']),
  failure: z.enum(failures).nullable(), notes, cueHelpful: z.boolean().nullable(),
  initiationMinutes: z.number().min(0).max(1440).nullable(),
}).refine((row) => Boolean(row.intentionId) !== Boolean(row.review), 'Choose an intention or a review')

export const reviewSchema = z.object({
  id, kind: z.enum(reviewKinds), day, answers: z.array(notes).max(6), preparation: z.array(notes).max(8),
  decision: z.enum(['pending', 'accepted', 'rejected', 'modified']), adjustment: notes, updatedAt: stamp,
})
export const challengeSchema = z.object({
  id, title, category: z.enum(categories), level: z.enum(levels), description: notes, benefit: notes,
  minutes: z.number().int().min(1).max(180), minimum: notes, criteria: notes,
  frequency: z.number().int().min(1).max(7), conditions: notes, safety: notes,
  directiveId: id.nullable(), intentionId: id.nullable(), archived: z.boolean(),
})
export const attemptSchema = z.object({
  id, challengeId: id, day, assignedAt: stamp, reportedAt: stamp.nullable(),
  result: z.enum(['pending', 'completed', 'minimum', 'skipped', 'rest']),
  anticipated: rating, experienced: rating, exhaustion: rating, minutes: z.number().int().min(0).max(180).nullable(), notes,
})
export const trainingSchema = z.object({
  id: z.literal('training'), phase: z.number().int().min(0).max(5), phaseStart: day.nullable(),
  paused: z.boolean(), maintain: z.boolean(), recoveryUntil: day.nullable(),
  minimumDays: z.number().int().min(1).max(90), adherence: z.number().int().min(1).max(100),
  challengeLimit: z.number().int().min(1).max(10), categories: z.array(z.enum(categories)).max(5),
  templateYear: z.number().int().min(1900).max(2200).nullable(),
  baseline: z.object({ wakeDelay: z.number().int().min(0).max(180).nullable(),
    unstimulated: z.number().int().min(0).max(180).nullable(), avoidance: notes })
    .default({ wakeDelay: null, unstimulated: null, avoidance: '' }),
  history: z.array(z.object({ phase: z.number().int().min(0).max(5), day, change: z.enum(['advance', 'reduce', 'start']) })),
})
export const settingsSchema = z.object({
  id: z.literal('settings'), enabled: z.boolean(), pausedUntil: stamp.nullable(),
  limit: z.number().int().min(1).max(12), cooldown: z.number().int().min(0).max(180),
  expiry: z.number().int().min(5).max(180), quietFrom: time, quietUntil: time,
  respectFocus: z.boolean(), restDays: z.boolean(), varyWording: z.boolean(),
  createdAt: stamp.nullable(), morning: time, midday: time, evening: time, weekly: time,
  weeklyDay: z.number().int().min(0).max(6), reviews: z.array(z.enum(reviewKinds)).max(4),
  journey: z.array(z.number().int().min(1).max(14)).max(14), journeySkipped: z.array(z.number().int().min(1).max(14)).max(14),
})
const deviceSchema = z.object({
  desktop: z.boolean(), tray: z.boolean(), quiet: z.boolean(), foreground: z.boolean(),
  apps: z.record(id, z.string().trim().regex(/^[\w .-]+\.exe$/i).max(100)),
  deliveries: z.array(z.object({ id, at: stamp, channel: z.enum(['in-app', 'desktop']), day })),
})
export const emptyReinforcement = () => ({
  version: 1 as const, directives: [], intentions: [], opportunities: [], reviews: [], challenges: [], attempts: [],
  settings: {
    id: 'settings' as const, enabled: false, pausedUntil: null, limit: 4, cooldown: 45, expiry: 30,
    quietFrom: '22:30', quietUntil: '07:00', respectFocus: true, restDays: false, varyWording: false,
    createdAt: null, morning: '07:00', midday: '12:30', evening: '22:00', weekly: '19:00',
    weeklyDay: 0, reviews: [...reviewKinds], journey: [], journeySkipped: [],
  },
  training: {
    id: 'training' as const, phase: 0, phaseStart: null, paused: false, maintain: false, recoveryUntil: null,
    minimumDays: 14, adherence: 80, challengeLimit: 6, categories: [...categories], templateYear: null, history: [],
    baseline: { wakeDelay: null, unstimulated: null, avoidance: '' },
  },
  device: { desktop: false, tray: false, quiet: false, foreground: false, apps: {}, deliveries: [] },
})

export const reinforcementSchema = z.object({
  version: z.literal(1),
  directives: uniqueRecords(directiveSchema), intentions: uniqueRecords(intentionSchema),
  opportunities: uniqueRecords(opportunitySchema), reviews: uniqueRecords(reviewSchema),
  challenges: uniqueRecords(challengeSchema), attempts: uniqueRecords(attemptSchema),
  settings: settingsSchema, training: trainingSchema, device: deviceSchema,
}).default(emptyReinforcement)
export const reinforcementRecordSchema = z.discriminatedUnion('collection', [
  z.object({ collection: z.literal('directives'), value: directiveSchema }),
  z.object({ collection: z.literal('intentions'), value: intentionSchema }),
  z.object({ collection: z.literal('opportunities'), value: opportunitySchema }),
  z.object({ collection: z.literal('reviews'), value: reviewSchema }),
  z.object({ collection: z.literal('challenges'), value: challengeSchema }),
  z.object({ collection: z.literal('attempts'), value: attemptSchema }),
  z.object({ collection: z.literal('settings'), value: settingsSchema }),
  z.object({ collection: z.literal('training'), value: trainingSchema }),
])
export type Reinforcement = z.infer<typeof reinforcementSchema>
export type ReinforcementRecord = z.infer<typeof reinforcementRecordSchema>
export type Directive = z.infer<typeof directiveSchema>
export type Intention = z.infer<typeof intentionSchema>
export type Opportunity = z.infer<typeof opportunitySchema>
export type Challenge = z.infer<typeof challengeSchema>
export type Attempt = z.infer<typeof attemptSchema>
export type ReviewKind = typeof reviewKinds[number]
export type Trigger = typeof triggerKinds[number]
