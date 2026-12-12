import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium, expect } from '@playwright/test'

const port = await new Promise((done, fail) => {
  const reservation = createServer()
  reservation.once('error', fail)
  reservation.listen(0, '127.0.0.1', () => {
    const number = reservation.address().port
    reservation.close(() => done(number))
  })
})
const installed = process.argv.includes('--installed')
const app = installed ? resolve(process.env.LOCALAPPDATA, 'Lock It Intentions QA', 'lock-it-intentions-qa.exe') :
  resolve('src-tauri/target/release/lock-it-intentions-qa.exe')
const child = spawn(app, ['--windows-login'], { stdio: 'ignore', windowsHide: true,
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port} --remote-debugging-address=127.0.0.1` } })
const url = 'http://127.0.0.1:' + port
let browser
try {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    assert.equal(child.exitCode, null)
    if (await fetch(url + '/json/version').then((result) => result.ok).catch(() => false)) {
      browser = await chromium.connectOverCDP(url)
      break
    }
    await delay(250)
  }
  assert(browser, 'The isolated Windows WebView2 never became ready')
  const context = browser.contexts()[0]
  const main = context.pages()[0] ?? await context.waitForEvent('page')
  await main.getByRole('link', { name: 'Lock It ACCOUNTABILITY' }).waitFor()
  assert.equal(await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('windows_login_launch')), true)
  const seed = main.getByRole('dialog', { name: 'Set up your workspace' })
  await Promise.race([seed.waitFor(), main.getByRole('heading', { name: 'Overview', exact: true }).waitFor()])
  if (await seed.isVisible()) {
    await seed.getByLabel('Display name').fill('Intentions QA')
    await seed.getByLabel('Sync across my computers').uncheck()
    await seed.getByRole('button', { name: 'Create local workspace' }).click()
  }
  await main.getByRole('link', { name: 'Intentions', exact: true }).click()
  await main.getByRole('link', { name: 'Directives', exact: true }).click()
  await main.getByRole('button', { name: 'Add five editable starters' }).click()
  await expect(main.getByRole('heading', { name: 'Begin intentionally', exact: true })).toBeVisible()
  await main.getByRole('link', { name: 'Schedule', exact: true }).click()
  const tray = main.getByLabel('Intentions shortcuts in the tray')
  if (!await tray.isChecked()) await tray.click()
  await expect(tray).toBeChecked()
  const pending = context.waitForEvent('page', { timeout: 12000 })
  await main.getByRole('button', { name: 'Open compact reminder window' }).click()
  const widget = await pending
  await expect(widget.getByText('Begin intentionally', { exact: true })).toBeVisible()
  await widget.getByRole('button', { name: 'Quick check-in' }).click()
  await expect(main.getByRole('dialog', { name: 'Quick intention check-in' })).toBeVisible()
  const workspace = await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('read_workspace', { mode: 'personal' }))
  assert.equal(workspace.data.reinforcement.directives.length, 5)
  assert.equal(workspace.data.reinforcement.device.tray, true)
  console.log('PASS Windows WebView2 startup marker, isolated SQLite, tray preference, widget IPC, and quick check-in routing')

  if (installed) {
    await main.keyboard.press('Escape')
    await main.getByRole('link', { name: 'If–then rules', exact: true }).click()
    if (!await main.getByRole('heading', { name: 'Read one QA note', exact: true }).isVisible()) {
      await main.getByRole('button', { name: 'New intention' }).click()
      const form = main.getByRole('dialog', { name: 'New intention' })
      await form.getByLabel('When').fill('I open the test workspace')
      await form.getByLabel('I will', { exact: true }).fill('Read one QA note')
      await form.getByRole('button', { name: 'Save intention' }).click()
    }
    await main.getByRole('button', { name: 'Check in', exact: true }).click()
    await expect(main.getByRole('dialog', { name: 'Read one QA note' })).toBeVisible()
    const event = new URLSearchParams(new URL(main.url()).hash.split('?')[1]).get('event')
    assert.match(event ?? '', /^[\da-f-]{36}$/i)
    const title = 'Lock It QA intention ' + process.pid
    const status = await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('desktop_status'))
    assert(['enabled', 'not-requested'].includes(status.notificationPermission), 'The installed QA app needs Windows toast permission')
    await main.evaluate(({ title, event }) => window.__TAURI_INTERNALS__.invoke('notify_desktop', {
      title, body: 'Open Lock It to review your next step.', path: '/intentions?event=' + event,
    }), { title, event })
    const inHistory = () => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `
$history = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType=WindowsRuntime]::History.GetHistory('com.lockit.accountability.qa.intentions')
@($history | Where-Object { $_.Content.GetXml() -match '${title}' }).Count`], { windowsHide: true, encoding: 'utf8' }).trim()
    await expect.poll(inHistory).toBe('1')
    console.log('PASS Windows accepted an intention toast from the isolated NSIS installation and recorded it in notification history')
  }
} finally {
  if (child.exitCode === null) child.kill()
  await browser?.close().catch(() => undefined)
}
