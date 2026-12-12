import { z } from 'zod'

export const syncScopes = ['core', 'responses', 'chat', 'memory', 'meal', 'hydration', 'workout', 'sleep', 'wellness', 'intentions'] as const
export const scopeSchema = z.enum(syncScopes)
export type SyncScope = z.infer<typeof scopeSchema>
export const syncKinds = ['profile', 'coordination', 'tasks', 'taskEvents', 'templates', 'plans', 'checks',
  'checkText', 'checkChat', 'taskNotes', 'eventNotes', 'recoveryText', 'responses', 'recovery', 'scoreEvents', 'scoreCorrections', 'sessions',
  'coachMemory', 'debriefs', 'wellness', 'reinforcement'] as const
export const kindSchema = z.enum(syncKinds)
export type SyncKind = z.infer<typeof kindSchema>
const entitySchema = z.string().regex(/^[A-Za-z0-9._:+-]{1,250}$/)
const revision = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER)
export const payloadSchema = z.record(z.string(), z.unknown()).nullable()
export const entityRecord = z.object({ scope: scopeSchema, kind: kindSchema, entity: entitySchema, payload: payloadSchema })
export type EntityRecord = z.infer<typeof entityRecord>
export const remoteRecord = entityRecord.extend({ sequence: revision, revision })
export type RemoteRecord = z.infer<typeof remoteRecord>
export const operationSchema = entityRecord.extend({
  opId: z.uuid(), deviceId: z.uuid(), baseRevision: revision, operation: z.enum(['put', 'delete']),
  timestamp: z.iso.datetime(), schema: z.literal(1), resolution: z.boolean(),
})
export type SyncOperation = z.infer<typeof operationSchema>
export const identitySchema = z.object({
  schema: z.literal(1), policy: z.literal(1), serverId: z.uuid(), deviceId: z.uuid(), deviceName: z.string().min(1).max(64),
  intentions: z.boolean().optional(),
})
export type SyncIdentity = z.infer<typeof identitySchema>
export const receiptSchema = z.object({
  opId: z.uuid(), status: z.enum(['accepted', 'conflict']), record: remoteRecord,
})
export const exchangeSchema = identitySchema.extend({
  receipts: z.array(receiptSchema).max(48), changes: z.array(remoteRecord).max(48), cursor: revision, more: z.boolean(),
})
export type SyncExchange = z.infer<typeof exchangeSchema>

export const syncOptions = z.object({
  scopes: z.array(scopeSchema.exclude(['core'])).max(syncScopes.length - 1),
  interval: z.number().int().min(30).max(900),
})
export type SyncOptions = z.infer<typeof syncOptions>

export const piStateSchema = identitySchema.merge(syncOptions).extend({
  url: z.url(), enabled: z.boolean(), lastSync: z.iso.datetime().nullable(),
  cursor: z.partialRecord(scopeSchema, revision), preferredReminder: z.uuid().nullable(),
  heads: z.record(z.string(), remoteRecord), outbox: z.record(z.string(), operationSchema),
  conflicts: z.record(z.string(), remoteRecord),
  reviewed: z.array(z.object({
    at: z.iso.datetime(), choice: z.enum(['local', 'server', 'both']),
    local: entityRecord.nullable(), remote: remoteRecord, retainedOperations: z.array(operationSchema),
  })).default([]),
})
export type PiSyncState = z.infer<typeof piStateSchema>
