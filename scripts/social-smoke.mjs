import assert from 'node:assert/strict'
import { createClient } from '@supabase/supabase-js'

const required = [
  'LOCK_IT_DEV_SUPABASE_URL', 'LOCK_IT_DEV_SUPABASE_PUBLISHABLE_KEY',
  'LOCK_IT_DEV_A_EMAIL', 'LOCK_IT_DEV_A_PASSWORD', 'LOCK_IT_DEV_B_EMAIL', 'LOCK_IT_DEV_B_PASSWORD',
]
const missing = required.filter((name) => !process.env[name])
if (missing.length) throw new Error('Missing development configuration: ' + missing.join(', '))
if (process.env.LOCK_IT_DEV_WRITE_FIXTURES !== '1') throw new Error('Enable writes only for a dedicated test project and two test users.')
const base = process.env.LOCK_IT_DEV_SUPABASE_URL
if (!base.startsWith('https://')) throw new Error('Use the HTTPS URL of the separate development project.')
const key = process.env.LOCK_IT_DEV_SUPABASE_PUBLISHABLE_KEY
const client = () => createClient(base, key, { auth: { persistSession: false, detectSessionInUrl: false } })
const a = client(), b = client()
const suffix = crypto.randomUUID().replaceAll('-', '').slice(0, 12)
const take = ({ data, error }) => {
  if (error) throw new Error('Supabase request failed (' + (error.code ?? error.status ?? 'unknown code') + ').')
  return data
}
const call = async (who, name, args = {}) => take(await who.rpc('lock_' + name, args))
const credentials = (which) => ({ email: process.env['LOCK_IT_DEV_' + which + '_EMAIL'], password: process.env['LOCK_IT_DEV_' + which + '_PASSWORD'] })
const names = { a: 'qa_a_' + suffix, b: 'qa_b_' + suffix }
const aId = take(await a.auth.signInWithPassword(credentials('A'))).user.id
const bId = take(await b.auth.signInWithPassword(credentials('B'))).user.id
assert.notEqual(aId, bId)
let channel
try {
  await call(a, 'profile', { handle: names.a, name: 'QA Account A', timezone_name: 'UTC' })
  await call(b, 'profile', { handle: names.b, name: 'QA Account B', timezone_name: 'UTC' })
  for (const [actor, target] of [[a, bId], [b, aId]]) {
    await call(actor, 'friend', { target_id: target, operation: 'unblock' })
    await call(actor, 'friend', { target_id: target, operation: 'remove' })
  }
  assert.equal((await call(a, 'find', { query: names.b }))[0].user_id, bId)
  let received
  channel = b.channel('lock-it-smoke-' + suffix).on('postgres_changes', {
    event: 'INSERT', schema: 'public', table: 'lock_inbox', filter: 'recipient=eq.' + bId,
  }, ({ new: row }) => { if (row.sender === aId && row.kind === 'friend request') received = row })
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Realtime did not subscribe within 20 seconds.')), 20_000)
    channel.subscribe((state) => {
      if (state === 'SUBSCRIBED') { clearTimeout(timeout); resolve() }
      if (state === 'CHANNEL_ERROR' || state === 'TIMED_OUT') { clearTimeout(timeout); reject(new Error('Realtime subscription failed.')) }
    })
  })
  await call(a, 'friend', { target_id: bId, operation: 'request' })
  for (let attempt = 0; !received && attempt < 100; attempt += 1) await new Promise((resolve) => setTimeout(resolve, 150))
  assert(received, 'Friend request must arrive through the authenticated Realtime subscription.')
  await assert.rejects(call(a, 'permission', { target_id: bId, setting: 'score', enabled: true }))
  await call(b, 'friend', { target_id: aId, operation: 'accept' })
  await call(a, 'permission', { target_id: bId, setting: 'score', enabled: true })
  const today = new Date().toISOString().slice(0, 10)
  await call(a, 'publish', { local_day: today, daily_score: 80, completed: 4, committed: 5, missed: 1, rest_day: false, observed_at: new Date().toISOString() })
  const friendOf = async () => (await call(b, 'social')).friends.find((entry) => entry.id === aId)
  assert.equal((await friendOf()).score, 80)
  await call(a, 'permission', { target_id: bId, setting: 'score', enabled: false })
  assert.equal((await friendOf()).score, null)

  const goal = await call(a, 'create_goal', {
    title_value: 'QA Study session ' + suffix, description_value: '', criteria_value: 'Complete one example',
    kind_value: 'First to finish', starts_value: new Date(Date.now() - 60_000).toISOString(),
    deadline_value: new Date(Date.now() + 3_600_000).toISOString(), zone_value: 'UTC', repeats_value: 'none', invitees: [bId],
  })
  const completion = { goal_key: goal, mutation_key: crypto.randomUUID(), reported: new Date().toISOString() }
  await assert.rejects(call(b, 'goal_report', completion))
  await call(b, 'goal_invite', { goal_key: goal, accept: true })
  await call(b, 'permission', { target_id: aId, setting: 'goal', enabled: true })
  await call(b, 'goal_report', completion)
  await call(b, 'goal_report', completion)
  assert.equal((await call(a, 'social')).goals.find((entry) => entry.id === goal).reports.length, 1)

  const recordId = crypto.randomUUID()
  const record = {
    id: recordId, title: 'Private QA fixture ' + suffix, description: '', criteria: '', category: 'Work',
    priority: 'Normal', day: today, start: null, due: null, estimate: 30, scored: true, checkpoint: null,
    deadlineCheck: false, subtasks: [], recurrence: 'none', status: 'Planned', completedAt: null,
    completionNotes: '', deletedAt: null, order: 1, seriesId: null,
  }
  const push = { mutation_id: crypto.randomUUID(), task_id: recordId, base_version: 0, record_payload: record }
  assert.equal((await call(a, 'push_task', push)).version, 1)
  assert.equal((await call(a, 'push_task', push)).version, 1)
  assert.equal((await call(a, 'push_task', { ...push, mutation_id: crypto.randomUUID() })).state, 'conflict')
  assert.deepEqual(take(await b.from('lock_task_records').select('id').eq('id', recordId)), [])
  assert(!JSON.stringify(await call(b, 'social')).includes(record.title))
  await call(a, 'friend', { target_id: bId, operation: 'block' })
  assert.equal(await friendOf(), undefined)
  assert.equal((await call(b, 'find', { query: names.a })).length, 0)
  console.log('PASS live two-account Auth, Realtime, friendship, sharing/revocation, goal idempotency, task isolation and blocking')
} finally {
  if (channel) await b.removeChannel(channel)
  await Promise.allSettled([a.auth.signOut({ scope: 'local' }), b.auth.signOut({ scope: 'local' })])
}
