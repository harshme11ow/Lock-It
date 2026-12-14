import { expect, test } from '@playwright/test'
import { blankTask, defaultPreferences, emptyWorkspace, newId } from '../src/domain/model'
import { excuseHistoricalCommitment, recordScores } from '../src/domain/scoring'
import { planDay, saveTask } from '../src/domain/tasks'

test('analytics exposes exact scores and score events with keyboard operation at compact width', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 820 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await page.getByRole('link', { name: 'Explore score events' }).click()
  await expect(page.getByRole('heading', { name: 'Intraday score' })).toBeVisible()
  await expect(page.locator('.page-entry')).toHaveCSS('animation-name', 'none')
  const filter = page.getByLabel('Event type')
  await filter.focus()
  await page.keyboard.press('ArrowDown')
  await expect(filter).toHaveValue('Deduction')
  await expect(page.getByRole('status').filter({ hasText: '1 of 2 events' })).toBeVisible()
  const deadline = page.locator('summary').filter({ hasText: 'Commitment deadline passed' })
  await deadline.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByText('Before 100% → after 80% · Policy v1')).toBeVisible()
  await expect(page.getByText('Recorded commitment · Draft portfolio case study')).toBeVisible()
  await expect(page.getByText('No recovery actions scheduled in this range')).toBeVisible()
  await page.getByLabel('Heatmap metric').selectOption('missed')
  await expect(page.getByText('No recorded activity for this metric in this range')).toBeVisible()

  await page.getByRole('button', { name: 'Last 7 days' }).click()
  const scoreData = page.locator('summary').filter({ hasText: 'View daily score data' })
  await scoreData.focus()
  await page.keyboard.press('Space')
  const table = page.getByRole('table', { name: 'Finalized scores and commitment counts' })
  await expect(table).toBeVisible()
  const scoreDay = table.getByRole('button', { name: /^View score events for / }).first()
  const selectedDay = await scoreDay.textContent()
  await scoreDay.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByLabel('Score day')).toBeFocused()
  await expect(page.getByLabel('Score day')).toHaveValue(selectedDay!)
  expect(await page.locator('body').evaluate((body) => body.scrollWidth)).toBeLessThanOrEqual(420)
})

test('weekly, monthly and Intention reviews expose sample sizes and sparse observations', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/#/analytics')
  await page.getByRole('button', { name: 'Weekly review' }).click()
  let dialog = page.getByRole('dialog', { name: 'Weekly review' })
  await expect(dialog.getByText(/Last 7 complete days/)).toBeVisible()
  await expect(dialog.getByText(/comparison needs at least three rated days/)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await page.getByRole('button', { name: 'Monthly review' }).click()
  dialog = page.getByRole('dialog', { name: 'Monthly review' })
  await expect(dialog.getByText(/Last 30 complete days/)).toBeVisible()
  await expect(dialog.getByRole('link', { name: 'View wellness trends' })).toBeVisible()
  await dialog.getByRole('link', { name: 'View reported Intention outcomes' }).click()
  const comparison = page.getByRole('table', { name: /Reported Intention outcomes compared/ })
  await expect(comparison.getByText('Insufficient data')).toHaveCount(3)
  await page.getByLabel('Date range').selectOption('30')
  await expect(page.getByRole('heading', { name: 'Monthly comparison' })).toBeVisible()
  await expect(comparison).toHaveAccessibleName('Reported Intention outcomes compared with the preceding 30 days')
  expect(await page.locator('body').evaluate((body) => body.scrollWidth)).toBeLessThanOrEqual(360)
})

test('shows audited corrections and recovery outcomes from a synthetic workspace', async ({ page }) => {
  const day = '2026-11-01'
  const now = Date.parse('2026-11-02T12:00:00Z')
  const data = emptyWorkspace()
  data.preferences = { ...defaultPreferences(), name: 'Analytics fixture', zone: 'UTC' }
  const task = saveTask(data, { ...blankTask(day, true), title: 'Review the lab results', due: '12:00' },
    Date.parse('2026-11-01T08:00:00Z'))
  planDay(data, day, Date.parse('2026-11-01T09:00:00Z'), 'committed')
  recordScores(data, Date.parse('2026-11-01T12:01:00Z'))
  recordScores(data, now - 3_600_000)
  excuseHistoricalCommitment(data, day, task.id, 'Wrong deadline on the locked plan', now)
  const action = { taskId: task.id, checkId: 'fixture:check', obstacle: 'Lab ran late', achievable: true,
    action: 'Review one measurement', start: day + 'T13:00:00.000Z', due: day + 'T14:00:00.000Z' }
  data.recovery.push(
    { ...action, id: newId(), completedAt: day + 'T13:45:00.000Z' },
    { ...action, id: newId(), completedAt: day + 'T14:30:00.000Z' },
    { ...action, id: newId(), completedAt: null },
    { ...action, id: newId(), due: '2026-11-03T14:00:00.000Z', completedAt: null },
  )
  await page.clock.setFixedTime(now)
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Overview', exact: true })).toBeVisible()
  await page.evaluate((workspace) => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('lock-it-preview')
    request.onsuccess = () => {
      const db = request.result
      const transaction = db.transaction('workspaces', 'readwrite')
      transaction.objectStore('workspaces').put({ revision: 1, data: workspace }, 'demo')
      transaction.oncomplete = () => { db.close(); resolve() }
      transaction.onerror = () => reject(transaction.error)
    }
    request.onerror = () => reject(request.error)
  }), data)
  await page.goto('/#/analytics')
  await page.reload()
  await page.getByLabel('Score day').fill(day)
  await page.getByLabel('Event type').selectOption('Correction')
  const correction = page.locator('summary').filter({ hasText: 'Wrong deadline on the locked plan' })
  await correction.click()
  await expect(page.getByText('Before 0% → after Unrated · Policy v1')).toBeVisible()
  for (const label of ['Completed by deadline', 'Completed after deadline', 'Past due and still open', 'Open with time remaining']) {
    const progress = page.getByRole('progressbar', { name: label })
    await expect(progress).toHaveAttribute('value', '1')
    await expect(progress).toHaveAttribute('max', '4')
  }
})
