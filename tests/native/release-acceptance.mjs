import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium, expect } from '@playwright/test'

const [phase] = process.argv.slice(2)
assert(process.platform === 'win32' && ['fresh', 'seed', 'upgrade'].includes(phase), 'Use fresh, seed, or upgrade on Windows.')
const fresh = phase === 'fresh'
const cycle050 = process.argv.includes('--cycle=050')
const baseVersion = cycle050 ? '0.4.0' : '0.3.1'
const releaseVersion = cycle050 ? '0.5.0' : '0.4.0'
const baseSchema = cycle050 ? 4 : 3
const python = process.env.LOCK_IT_TEST_PYTHON
assert(python, 'Set LOCK_IT_TEST_PYTHON to the fixture Python interpreter.')
const cycle = cycle050 ? '050' : '040'
const folder = 'Lock It ' + cycle + (fresh ? ' Fresh QA' : ' Upgrade QA')
const caseName = fresh ? 'fresh' : 'upgrade'
const id = 'com.lockit.accountability.qa.rc' + cycle + caseName
const exe = join(process.env.LOCALAPPDATA, folder, 'lock-it-' + cycle + '-' + caseName + '-qa.exe')
const db = join(process.env.APPDATA, id, 'lock-it.sqlite3')
const taskTitle = cycle050 ? 'Synthetic 040 upgrade fixture' : 'Synthetic 031 upgrade fixture'
const profile = 'Release acceptance QA'

function inspect() {
  return JSON.parse(execFileSync(python, ['-IB', '-c', `
import json, sqlite3, sys
from pathlib import Path
with sqlite3.connect(Path(sys.argv[1]).as_uri() + "?mode=ro", uri=True) as db:
    prefs = db.execute("select preferences from workspace where mode='personal'").fetchone()
    records = db.execute("select collection, id, payload from workspace_record where mode='personal' and (collection='plans' or (collection='tasks' and json_extract(payload, '$.title')=?)) order by collection, id", (sys.argv[2],)).fetchall()
    print(json.dumps(dict(schema=db.execute("pragma user_version").fetchone()[0], integrity=db.execute("pragma integrity_check").fetchone()[0], profile=json.loads(prefs[0])["name"], records=records)))
`, db, taskTitle], { windowsHide: true, encoding: 'utf8' }))
}

assert(existsSync(exe), 'Install the matching QA installer before running the harness.')
const resumeSeed = phase === 'seed' && process.argv.includes('--resume-seed')
if (resumeSeed) {
  const seed = inspect()
  assert.equal(seed.schema, baseSchema)
  assert.equal(seed.profile, profile)
  assert.deepEqual(seed.records, [], 'Resume is reserved for an incomplete QA onboarding with no fixture records.')
} else if (phase !== 'upgrade') {
  assert(!existsSync(db), 'This acceptance case requires an unused QA profile.')
}
const before = phase === 'upgrade' ? inspect() : null
if (before) {
  assert.equal(before.schema, baseSchema)
  assert.equal(before.integrity, 'ok')
  assert.equal(before.profile, profile)
  assert(before.records.some(([kind]) => kind === 'tasks'))
  assert(before.records.some(([kind]) => kind === 'plans'))
}

const port = await new Promise((done, fail) => {
  const server = createServer()
  server.once('error', fail)
  server.listen(0, '127.0.0.1', () => {
    const number = server.address().port
    server.close(() => done(number))
  })
})
const child = spawn(exe, ['--windows-login'], { windowsHide: true, stdio: 'ignore',
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port} --remote-debugging-address=127.0.0.1` } })
const exited = new Promise((done) => child.once('exit', done))
const address = 'http://127.0.0.1:' + port
let browser

try {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    assert.equal(child.exitCode, null)
    if (await fetch(address + '/json/version').then((response) => response.ok).catch(() => false)) {
      browser = await chromium.connectOverCDP(address)
      break
    }
    await delay(250)
  }
  assert(browser, 'The QA WebView2 did not launch.')
  const context = browser.contexts()[0]
  const page = context.pages()[0] ?? await context.waitForEvent('page')
  await expect(page.getByRole('link', { name: 'Lock It ACCOUNTABILITY' })).toBeVisible({ timeout: 20000 })
  const desktopStatus = await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('desktop_status'))
  assert.equal(desktopStatus.version, phase === 'seed' ? baseVersion : releaseVersion)

  if (!before && !resumeSeed) {
    const setup = page.getByRole('dialog', { name: 'Set up your workspace' })
    await setup.getByLabel('Display name').fill(profile)
    await setup.getByLabel('Sync across my computers').uncheck()
    await setup.getByRole('button', { name: 'Create local workspace' }).click()
  }
  await expect(page.getByRole('heading', { name: 'Overview', exact: true })).toBeVisible()
  if (phase === 'seed') {
    await page.getByRole('button', { name: 'New task' }).click()
    await page.getByLabel('Title', { exact: true }).fill(taskTitle)
    await page.getByRole('button', { name: 'More task details' }).click()
    await page.getByLabel('Description').fill('Preserve this synthetic task through migration.')
    await page.getByRole('button', { name: 'Create task' }).click()
    await expect(page.getByRole('link', { name: taskTitle })).toBeVisible()
    await page.getByRole('button', { name: 'Plan my day' }).click()
    await page.getByRole('button', { name: 'Lock plan' }).click()
    await expect(page.getByRole('button', { name: 'View daily plan' })).toBeVisible()
  } else {
    if (before) {
      await expect(page.getByRole('link', { name: taskTitle })).toBeVisible()
      const after = inspect()
      assert.equal(after.schema, 4)
      assert.equal(after.integrity, 'ok')
      assert.equal(after.profile, before.profile)
      assert.deepEqual(after.records, before.records, 'Task and locked plan payloads changed during upgrade.')
      console.log('PASS ' + baseVersion + ' to ' + releaseVersion + ' NSIS upgrade preserved the fixture profile, task, and original locked plan.')
    }
    assert.equal(await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('windows_login_launch')), true)
    await page.getByRole('link', { name: 'Intentions', exact: true }).click()
    await page.getByRole('link', { name: 'Directives', exact: true }).click()
    await page.getByRole('button', { name: 'Add five editable starters' }).click()
    await expect(page.getByRole('heading', { name: 'Begin intentionally', exact: true })).toBeVisible()
    await page.getByRole('link', { name: 'Schedule', exact: true }).click()
    const widgetReady = context.waitForEvent('page', { timeout: 15000 })
    await page.getByRole('button', { name: 'Open compact reminder window' }).click()
    const widget = await widgetReady
    await expect(widget.getByText('Begin intentionally', { exact: true })).toBeVisible()
    await widget.getByRole('button', { name: 'Quick check-in' }).click()
    await expect(page.getByRole('dialog', { name: 'Quick intention check-in' })).toBeVisible()
    await page.keyboard.press('Escape')
    await page.getByRole('link', { name: 'If–then rules', exact: true }).click()
    await page.getByRole('button', { name: 'New intention' }).click()
    const form = page.getByRole('dialog', { name: 'New intention' })
    await form.getByLabel('When').fill('I open the QA workspace')
    await form.getByLabel('I will', { exact: true }).fill('Open a synthetic note')
    await form.getByRole('button', { name: 'Save intention' }).click()
    await page.getByRole('button', { name: 'Check in', exact: true }).click()
    const report = page.getByRole('dialog', { name: 'Open a synthetic note' })
    await expect(report).toBeVisible()
    const event = new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('event')
    assert.match(event ?? '', /^[\da-f-]{36}$/i)
    const title = 'Lock It release QA ' + process.pid
    assert(['enabled', 'not-requested'].includes(desktopStatus.notificationPermission))
    await page.evaluate(({ title, event }) => window.__TAURI_INTERNALS__.invoke('notify_desktop', {
      title, body: 'Synthetic acceptance cue.', path: '/intentions?event=' + event,
    }), { title, event })
    const inHistory = () => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `
$history = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType=WindowsRuntime]::History.GetHistory('${id}')
@($history | Where-Object { $_.Content.GetXml() -match '${title}' }).Count`], { windowsHide: true, encoding: 'utf8' }).trim()
    await expect.poll(inHistory).toBe('1')
    console.log('PASS ' + releaseVersion + ' installed WebView2, Intentions, widget routing, and Windows toast history.')
  }
  void page.evaluate(() => window.__TAURI_INTERNALS__.invoke('quit_lock_it')).catch(() => undefined)
  const code = await Promise.race([exited, delay(12000, 'timeout', { ref: false })])
  assert.equal(code, 0, 'The QA app must exit cleanly.')
  const stored = inspect()
  assert.equal(stored.integrity, 'ok')
  assert.equal(stored.schema, phase === 'seed' ? baseSchema : 4)
  console.log('PASS ' + phase + ' phase with verified SQLite integrity and native clean shutdown.')
} finally {
  if (child.exitCode === null) child.kill()
  await browser?.close().catch(() => undefined)
}
