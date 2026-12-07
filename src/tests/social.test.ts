import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { blankTask, defaultPreferences, emptyWorkspace } from '../domain/model'
import { projectDailyPlan, stageDailyPlan, flushDailyPlan, type PlanReceipt } from '../domain/dailySync'
import { planDay, saveTask } from '../domain/tasks'

const alice = '8ca76858-a28b-4c08-a0be-8090a6d3e8e4'
const bob = 'a195f536-cb33-47ec-8114-e52558dc3281'
const carol = 'a9c207dd-a48f-4655-a016-4b88e25c86a3'
const task = '302c840c-0b7a-4acb-8d04-d928754727ab'
let db: PGlite

function setUser(user: string) {
  return db.query("select set_config('request.jwt.claim.sub',$1,false)", [user])
}
async function latest() {
  const response = await db.query<{ snapshot: { friends: { score: number | null; state: string }[]; inbox: { kind: string }[]; goals: { reports: unknown[] }[] } }>(
    'select public.lock_social() as snapshot')
  return response.rows[0].snapshot
}

beforeAll(async () => {
  db = await PGlite.create()
  await db.exec(readFileSync('supabase/tests/bootstrap.sql', 'utf8'))
  await db.exec(readFileSync('supabase/migrations/202612060001_lock_it.sql', 'utf8'))
  await db.exec(readFileSync('supabase/migrations/202612070001_daily_plan_foundation.sql', 'utf8'))
  await db.query('insert into auth.users values ($1),($2),($3)', [alice, bob, carol])
  await db.exec('set role authenticated')
  for (const [id, username] of [[alice, 'alice'], [bob, 'bob'], [carol, 'carol']]) {
    await setUser(id)
    await db.query("select public.lock_profile($1,$1,'UTC')", [username])
  }
}, 30_000)
afterAll(async () => db?.close())

describe('authenticated PostgreSQL workflows', () => {
  it('requires acceptance and revokes disclosures immediately', async () => {
    await setUser(alice)
    await db.query("select public.lock_friend($1,'request')", [bob])
    await expect(db.query("select public.lock_permission($1,'score',true)", [bob])).rejects.toThrow(/accepted friendship/)
    await setUser(bob)
    expect((await latest()).friends[0]).toMatchObject({ state: 'incoming', score: null })
    expect((await latest()).inbox.filter((notice) => notice.kind === 'friend request')).toHaveLength(1)
    await db.query("select public.lock_friend($1,'accept')", [alice])
    await setUser(alice)
    await db.query("select public.lock_permission($1,'score',true)", [bob])
    await db.query("select public.lock_publish((now() at time zone 'UTC')::date,80,4,5,1,false,now())")
    await setUser(bob)
    expect((await latest()).friends[0]).toMatchObject({ state: 'accepted', score: 80 })
    await setUser(alice)
    await db.query("select public.lock_permission($1,'score',false)", [bob])
    await setUser(bob)
    expect((await latest()).friends[0].score).toBeNull()
  })

  it('requires accepted goal membership and deduplicates completion receipts and notices', async () => {
    await setUser(alice)
    const goal = (await db.query<{ id: string }>(
      "select public.lock_create_goal('Study together','','Solve the practice set','First to finish',now()-interval '1 hour',now()+interval '1 hour','UTC','none',array[$1]::uuid[]) as id",
      [bob])).rows[0].id
    const receipt = crypto.randomUUID()
    await setUser(bob)
    await expect(db.query('select public.lock_goal_report($1,$2,now())', [goal, receipt])).rejects.toThrow(/membership/)
    await db.query('select public.lock_goal_invite($1,true)', [goal])
    await db.query("select public.lock_permission($1,'goal',true)", [alice])
    await db.query('select public.lock_goal_report($1,$2,now())', [goal, receipt])
    await db.query('select public.lock_goal_report($1,$2,now())', [goal, receipt])
    await setUser(alice)
    expect((await latest()).goals[0].reports).toHaveLength(1)
    expect((await latest()).inbox.filter((notice) => notice.kind === 'goal finished')).toHaveLength(1)
    await setUser(carol)
    expect((await latest()).goals).toHaveLength(0)
  })

  it('enforces per-account task reads, idempotent mutation receipts, and version conflicts', async () => {
    await setUser(alice)
    const payload = { ...blankTask('2026-12-06', true), id: task, title: 'Private work', status: 'Planned',
      completedAt: null, completionNotes: '', deletedAt: null, order: 1, seriesId: null }
    const write = (mutation: string, base: number) => db.query<{ result: { state: string; version: number } }>(
      'select public.lock_push_task($1,$2,$3,$4) as result', [mutation, task, base, payload])
    const receipt = crypto.randomUUID()
    expect((await write(receipt, 0)).rows[0].result).toEqual({ state: 'accepted', version: 1 })
    expect((await write(receipt, 0)).rows[0].result).toEqual({ state: 'accepted', version: 1 })
    expect((await write(crypto.randomUUID(), 0)).rows[0].result).toMatchObject({ state: 'conflict', version: 1 })
    await setUser(bob)
    expect((await db.query('select payload from public.lock_task_records where owner=$1', [alice])).rows).toEqual([])
    await expect(db.query('select * from public.lock_summaries')).rejects.toThrow(/permission denied/)
  })

  it('requires mutual alert consent, fresh data and a workday, with one alert per day', async () => {
    const permission = (person: string, setting: string) => db.query('select public.lock_permission($1,$2,true)', [person, setting])
    const publish = (rest: boolean, at = new Date().toISOString()) => db.query(
      "select public.lock_publish((now() at time zone 'UTC')::date,60,3,5,2,$1,$2)", [rest, at])
    const alertSettings = "select public.lock_alert_settings(true,2,'00:00',(current_utc+interval '3 minutes')::time,(current_utc+interval '4 minutes')::time) from (select (now() at time zone 'UTC')::time as current_utc) timing"
    await setUser(alice)
    await db.query(alertSettings)
    await permission(bob, 'partner')
    await permission(bob, 'intervene')
    await publish(false)
    await setUser(bob)
    expect((await latest()).inbox.filter((notice) => notice.kind === 'intervention')).toHaveLength(0)
    await db.query(alertSettings)
    await permission(alice, 'partner')
    await permission(alice, 'intervene')
    await setUser(alice)
    await expect(publish(false, new Date(Date.now() - 3_600_000).toISOString())).rejects.toThrow(/current local data/)
    await publish(true)
    await setUser(bob)
    expect((await latest()).inbox.filter((notice) => notice.kind === 'intervention')).toHaveLength(0)
    await setUser(alice)
    await publish(false)
    await publish(false)
    await setUser(bob)
    expect((await latest()).inbox.filter((notice) => notice.kind === 'intervention')).toHaveLength(1)
    await setUser(alice)
    await db.query("select public.lock_alert_settings(false,2,'00:00','22:00','08:00')")
    await setUser(bob)
    expect((await latest()).inbox.filter((notice) => notice.kind === 'intervention')).toHaveLength(0)
  })

  it('removes friend access, hides search results, and prevents further requests when blocked', async () => {
    await setUser(alice)
    await db.query("select public.lock_friend($1,'block')", [bob])
    expect((await latest()).friends).toHaveLength(0)
    await setUser(bob)
    expect((await db.query("select * from public.lock_find('alice')")).rows).toHaveLength(0)
    expect((await latest()).goals).toHaveLength(0)
    await expect(db.query("select public.lock_friend($1,'request')", [alice])).rejects.toThrow(/unavailable/)
  })

  it('accepts a private daily plan once, retains conflict state and refuses changed locked commitments', async () => {
    const data = { ...emptyWorkspace(), preferences: { ...defaultPreferences(), name: 'fixture', zone: 'UTC' } }
    const day = '2026-12-07'
    const now = Date.parse(day + 'T10:00:00Z')
    saveTask(data, { ...blankTask(day, true), title: 'Private fixture title', description: 'Private detail', due: '18:00' }, now)
    planDay(data, day, now, 'committed', 'Private reason')
    const manifest = projectDailyPlan(data.plans[0])
    expect(JSON.stringify(manifest)).not.toContain('Private')
    const event = stageDailyPlan(data.plans[0], 0)
    await setUser(alice)
    const push = async (entry: typeof event) => (await db.query<{ result: PlanReceipt }>(
      'select public.lock_push_daily_plan($1,$2,$3) as result', [entry.id, entry.base, entry.manifest])).rows[0].result
    const acknowledgements: number[] = []
    const ack = async (_id: string, version: number) => { acknowledgements.push(version) }
    await flushDailyPlan(event, push, ack)
    await flushDailyPlan(JSON.parse(JSON.stringify(event)) as typeof event, push, ack)
    expect(acknowledgements).toEqual([1, 1])
    expect(await flushDailyPlan({ ...event, id: crypto.randomUUID() }, push, ack)).toMatchObject({ state: 'conflict', revision: 1 })
    const changed = { ...manifest, commitments: [] }
    expect(await push({ ...event, id: crypto.randomUUID(), base: 1, manifest: changed })).toMatchObject({ state: 'locked', revision: 1 })
    await expect(push({ ...event, manifest: changed })).rejects.toThrow(/different daily plan/)
    expect(acknowledgements).toEqual([1, 1])
    await setUser(bob)
    expect((await db.query('select * from public.lock_daily_plans where owner=$1', [alice])).rows).toEqual([])
    await expect(db.query('select * from public.lock_daily_plan_receipts')).rejects.toThrow(/permission denied/)
    const rawWithNotes = { ...manifest, wellness: ['private fixture'] }
    await expect(db.query('select public.lock_push_daily_plan($1,0,$2)', [crypto.randomUUID(), rawWithNotes])).rejects.toThrow(/Invalid daily plan manifest/)
  })
})
