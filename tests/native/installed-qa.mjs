import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { createServer as createHttpServer } from 'node:http'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium, expect } from '@playwright/test'

// This harness deliberately targets only the separately installed QA edition.
const phase = process.argv[2]
if (process.platform !== 'win32' || !['seed', 'upgrade', 'fresh'].includes(phase)) {
  throw new Error('Run on Windows with a separate Lock It QA installer and choose seed, upgrade, or fresh.')
}
const appPath = join(process.env.LOCALAPPDATA, phase === 'fresh' ? 'Lock It QA Fresh' : 'Lock It QA', 'lock-it.exe')
const identity = phase === 'fresh' ? 'com.lockit.accountability.qa.fresh' : 'com.lockit.accountability.qa'
const profile = join(process.env.APPDATA, identity)
const fixtureTitle = 'QA fixture – verify across versions'
const winPS = (command) => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command],
  { windowsHide: true, encoding: 'utf8' }).trim()

async function freePort() {
  const server = createServer()
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  await new Promise((resolve) => server.close(resolve))
  return port
}

function stopGracefully(child) {
  const result = winPS('$p=Get-Process -Id ' + child.pid + ' -ErrorAction SilentlyContinue; if ($p -and $p.ProcessName -eq "lock-it") { $p.CloseMainWindow() }')
  return /True/i.test(result)
}

async function launch() {
  const port = await freePort()
  const begin = Date.now()
  const env = { ...process.env,
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=' + port + ' --remote-debugging-address=127.0.0.1',
    PATH: [join(process.env.SystemRoot, 'System32'), process.env.SystemRoot].join(';'),
  }
  const child = spawn(appPath, { env, stdio: 'ignore' })
  const exited = new Promise((resolve, reject) => { child.once('exit', resolve); child.once('error', reject) })
  let browser
  try {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      if (child.exitCode !== null) throw new Error('QA application exited before WebView2 started.')
      const url = 'http://127.0.0.1:' + port
      const ready = await fetch(url + '/json/version').then((response) => response.ok).catch(() => false)
      if (ready) {
        browser = await chromium.connectOverCDP(url, { timeout: 10000 })
        break
      }
      await delay(250)
    }
    assert(browser, 'QA WebView2 did not expose the test CDP endpoint.')
    const context = browser.contexts()[0]
    const page = context.pages()[0] ?? await context.waitForEvent('page')
    await expect(page.getByRole('link', { name: 'Lock It ACCOUNTABILITY' })).toBeVisible({ timeout: 20_000 })
    const native = await page.evaluate(() => ({ ipc: Boolean(window.__TAURI_INTERNALS__), hostname: location.hostname }))
    assert.equal(native.ipc, true)
    assert(native.hostname === 'tauri.localhost' || native.hostname === 'localhost')
    console.log('Installed webview responded in ' + (Date.now() - begin) + ' ms')
    return { page, child, browser, exited, env }
  } catch (error) {
    await browser?.close().catch(() => undefined)
    if (child.exitCode === null) child.kill()
    throw error
  }
}

async function close(host) {
  assert(stopGracefully(host.child), 'The isolated app did not accept a normal window close.')
  const code = await Promise.race([host.exited, delay(12000, 'timeout', { ref: false })])
  await host.browser.close().catch(() => undefined)
  assert.equal(code, 0, 'QA application should exit cleanly.')
}

async function nativeSqliteExists() {
  const header = (await readFile(join(profile, 'lock-it.sqlite3'))).subarray(0, 16)
  assert.equal(header.toString('utf8'), 'SQLite format 3\0')
}

async function addTask(page, title) {
  await page.getByRole('button', { name: 'New task' }).click()
  await page.getByLabel('Title', { exact: true }).fill(title)
  await page.getByRole('button', { name: 'Create task' }).click()
  await expect(page.getByRole('link', { name: title })).toBeVisible({ timeout: 12_000 })
}

function qaAutostartRegistered() {
  const result = winPS(`$run = Get-ItemProperty -LiteralPath 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run' -ErrorAction SilentlyContinue
if ($run) { [bool]($run.'Lock It QA' -like ('*' + (Join-Path $env:LOCALAPPDATA 'Lock It QA\\lock-it.exe') + '*')) } else { $false }`)
  return result === 'True'
}

function toastInHistory() {
  try {
    return Number(winPS(`$ErrorActionPreference='Stop'
$history = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType=WindowsRuntime]::History.GetHistory('${identity}')
@($history | Where-Object { $_.Content.GetXml() -match 'Lock It test notification' }).Count`))
  } catch { return 0 }
}

const status = (page) => page.evaluate(() => window.__TAURI_INTERNALS__.invoke('desktop_status'))

async function ollamaTransportChecks(page) {
  let hold = false
  let waiting = false
  let disconnected = false
  const server = createHttpServer((request, response) => {
    if (request.url !== '/api/tags') { response.writeHead(404).end(); return }
    if (hold) {
      waiting = true
      response.on('close', () => { disconnected = true })
      return
    }
    response.writeHead(200, { 'Content-Type': 'application/json' })
    response.end('{"models":[{"name":"qa-local-fixture:1"}]}')
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    await page.getByLabel('Coach provider').selectOption('ollama')
    await page.getByLabel('Server URL').fill('http://127.0.0.1:' + server.address().port)
    await page.getByLabel('Model', { exact: true }).fill('qa-local-fixture:1')
    await page.getByRole('button', { name: 'Test connection' }).click()
    await expect(page.getByText('Connected. 1 installed models.', { exact: true })).toBeVisible()
    hold = true
    await page.getByRole('button', { name: 'Test connection' }).click()
    await expect.poll(() => waiting).toBe(true)
    await page.getByRole('button', { name: 'Cancel test' }).click()
    await expect(page.getByText('Connection test cancelled.', { exact: true })).toBeVisible()
    await expect.poll(() => disconnected).toBe(true)
    await page.getByLabel('Coach provider').selectOption('rules')
    console.log('PASS installed Rust Ollama transport reached and cancelled a request to a local HTTP fixture; no model was used')
  } finally {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  }
}

async function notificationChecks(page) {
  const { notificationPermission, notificationError } = await status(page)
  console.log('Windows toast permission: ' + notificationPermission + (notificationError ? ' (' + notificationError + ')' : ''))
  if (notificationPermission !== 'enabled' && notificationPermission !== 'not-requested') {
    console.log('SKIP Windows delivery because the notification broker did not allow it.')
    return
  }
  const previous = toastInHistory()
  await page.getByRole('button', { name: 'Send test notification' }).click()
  await expect(page.getByText('Test notification sent.', { exact: true })).toBeVisible()
  await expect.poll(async () => (await status(page)).notificationPermission).toBe('enabled')
  if (previous === 0) await expect.poll(toastInHistory).toBeGreaterThan(0)
  console.log('PASS Windows accepted the installed app toast and the matching toast is in notification history')
}

async function desktopChecks(host) {
  const { page } = host
  const startup = page.getByLabel('Start Lock It at login')
  if (qaAutostartRegistered()) {
    await expect(startup).toBeChecked()
    await startup.click()
    await expect(startup).not.toBeChecked()
  }
  await expect.poll(qaAutostartRegistered).toBe(false)
  await startup.click()
  await expect(startup).toBeChecked()
  await expect.poll(qaAutostartRegistered).toBe(true)
  await startup.click()
  await expect(startup).not.toBeChecked()
  await expect.poll(qaAutostartRegistered).toBe(false)
  console.log('PASS toggled only the QA current-user launch-at-login entry')

  await notificationChecks(page)

  const tray = page.getByLabel('Keep Lock It in the tray when minimized or closed')
  const shortcut = page.getByLabel('Global quick-add shortcut (Ctrl+Alt+Shift+L)')
  await tray.check()
  await shortcut.check()
  await page.getByRole('button', { name: 'Save settings' }).click()
  await expect.poll(async () => (await status(page)).quickAddRegistered).toBe(true)
  assert.equal(await stopGracefully(host.child), true)
  await expect.poll(async () => (await status(page)).windowVisible).toBe(false)
  assert.equal(host.child.exitCode, null)
  const heartbeat = () => page.evaluate(async () => {
    const workspace = await window.__TAURI_INTERNALS__.invoke('read_workspace', { mode: 'personal' })
    return workspace.data.schedulerObservedAt
  })
  const lastObservation = await heartbeat()
  await expect.poll(heartbeat, { timeout: 75_000, intervals: [1000, 4000] }).not.toBe(lastObservation)
  const second = spawn(appPath, { env: host.env, stdio: 'ignore' })
  try {
    await expect.poll(async () => (await status(page)).windowVisible).toBe(true)
    await expect.poll(() => second.exitCode).toBe(0)
  } finally { if (second.exitCode === null) second.kill() }
  await tray.uncheck()
  await shortcut.uncheck()
  await page.getByRole('button', { name: 'Save settings' }).click()
  await expect.poll(async () => (await status(page)).tray).toBe(false)
  console.log('PASS registered quick-add; scheduler persisted in the tray; a second launch reopened the existing window')
}

let host = await launch()
try {
  const { page } = host
  if (phase === 'seed' || phase === 'fresh') {
    await expect(page.getByText('Demo mode', { exact: true })).toBeVisible({ timeout: 12_000 })
    await page.getByRole('button', { name: 'Start my workspace' }).click()
    await page.getByLabel('Display name').fill('QA Local')
    await page.getByRole('button', { name: 'Create local workspace' }).click()
    await expect(page.getByRole('heading', { name: 'Overview', exact: true })).toBeVisible({ timeout: 12_000 })
    await addTask(page, fixtureTitle)
    await page.getByRole('link', { name: 'Focus Mode', exact: true }).click()
    await page.getByRole('button', { name: 'Stopwatch' }).click()
    await page.getByRole('button', { name: 'Start focus' }).click()
    await page.getByRole('button', { name: 'Pause' }).click()
    await expect(page.getByText('Paused', { exact: true })).toBeVisible()
    console.log('PASS first launch, accountless onboarding and native IPC')
    if (phase === 'fresh') {
      assert.equal((await status(page)).version, '0.2.0')
      await page.getByRole('link', { name: 'Settings', exact: true }).click()
      await notificationChecks(page)
      await ollamaTransportChecks(page)
    }
  } else {
    await expect(page.getByRole('link', { name: fixtureTitle })).toBeVisible({ timeout: 12_000 })
    await page.getByRole('link', { name: 'Focus Mode', exact: true }).click()
    await expect(page.getByText('Paused', { exact: true })).toBeVisible()
    await page.getByRole('link', { name: 'Settings', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Desktop diagnostics' })).toBeVisible({ timeout: 12_000 })
    await expect(page.getByText('0.2.0', { exact: true })).toBeVisible({ timeout: 12_000 })
    const download = page.waitForEvent('download', { timeout: 12_000 })
    await page.getByRole('button', { name: 'Export JSON backup' }).click()
    const artifact = await download
    const archive = JSON.parse(await readFile(await artifact.path(), 'utf8'))
    assert(archive.data.tasks.some((task) => task.title === fixtureTitle))
    await page.getByLabel('Restore from a Lock It backup').setInputFiles({
      name: 'qa-local-backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(archive)),
    })
    await page.getByRole('button', { name: 'Replace workspace' }).click()
    await expect(page.getByText('Backup restored.', { exact: true })).toBeVisible({ timeout: 12_000 })
    console.log('PASS installed upgrade preserved fixture and focus state; native JSON export and restore')
    await desktopChecks(host)
  }
  await nativeSqliteExists()
  await close(host)
  host = await launch()
  await expect(host.page.getByRole('link', { name: 'Overview', exact: true })).toBeVisible()
  await host.page.getByRole('link', { name: 'Overview', exact: true }).click()
  await expect(host.page.getByRole('link', { name: fixtureTitle })).toBeVisible({ timeout: 12_000 })
  await close(host)
  console.log('PASS SQLite persistence across a real process exit and relaunch with no Node, VS Code, or Vite on app PATH')
} finally {
  if (host.child.exitCode === null) host.child.kill()
}
