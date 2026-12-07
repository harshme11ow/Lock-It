import { z } from 'zod'
import { dayKey, newId, timestamp, timezone, type Plan } from './model'

const points = z.number().int().min(0).max(100)
export const dailyManifestSchema = z.strictObject({
  v: z.literal(1),
  day: dayKey,
  zone: timezone,
  committedAt: timestamp,
  closedAt: timestamp,
  kind: z.enum(['committed', 'rest']),
  policy: z.strictObject({ version: z.literal(1), penalty: points, cap: points, grace: z.number().int().min(5).max(720) }),
  commitments: z.array(z.strictObject({
    taskId: z.uuid(), dueAt: timestamp, checkTimes: z.array(timestamp).max(2),
  })).max(500),
}).refine((input) => new Set(input.commitments.map(({ taskId }) => taskId)).size === input.commitments.length,
  'A plan can contain each commitment once.')

export type DailyManifest = z.infer<typeof dailyManifestSchema>
export interface PlanMutation {
  id: string
  base: number
  manifest: DailyManifest
}
export type PlanReceipt = { state: 'accepted'; revision: number } |
  { state: 'conflict'; revision: number; manifest: DailyManifest | null } |
  { state: 'locked'; revision: number; manifest: DailyManifest }

export function projectDailyPlan(plan: Plan): DailyManifest {
  return dailyManifestSchema.parse({
    v: 1, day: plan.day, zone: plan.zone, committedAt: plan.committedAt, closedAt: plan.closedAt, kind: plan.kind,
    policy: { version: 1, penalty: plan.penalty, cap: plan.penaltyCap, grace: plan.grace },
    commitments: plan.commitments.map(({ taskId, dueAt, checkTimes }) =>
      ({ taskId, dueAt, checkTimes: [...new Set(checkTimes ?? [])].sort() })).sort((a, b) => a.taskId.localeCompare(b.taskId)),
  })
}

export function stageDailyPlan(plan: Plan, base: number): PlanMutation {
  if (!Number.isSafeInteger(base) || base < 0) throw new Error('Invalid daily plan revision.')
  return { id: newId(), base, manifest: projectDailyPlan(plan) }
}

// The injected transport/ack store lets a future client retry the same durable mutation.
// Conflicts stay pending for inspection instead of being acknowledged or overwritten.
export async function flushDailyPlan(
  event: PlanMutation,
  push: (event: PlanMutation) => Promise<PlanReceipt>,
  acknowledge: (id: string, revision: number) => Promise<void>,
) {
  const receipt = await push(event)
  if (receipt.state === 'accepted') await acknowledge(event.id, receipt.revision)
  return receipt
}
