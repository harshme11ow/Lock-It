import { expect, test } from '@playwright/test'
import { defaultPreferences, emptyWorkspace } from '../src/domain/model'

test('enrolls from Settings, queues an offline task, and clears the queue after reconnecting', async ({ page }) => {
  const initial = emptyWorkspace()
  initial.preferences = { ...defaultPreferences(), name: 'Casey', zone: 'UTC' }
  const identity = { serverId: '1ca2fe0b-c60d-4f57-b082-c397d9d2e242', deviceId: '5cb21b07-89f9-401c-a3d6-a26af688a78a',
    deviceName: 'Test laptop', schema: 1, policy: 1 }
  await page.addInitScript(({ data, device }) => {
    localStorage.setItem('lock-it-mode', 'personal')
    Object.defineProperty(navigator, 'userAgent', { value: 'Windows test WebView' })
    let saved: { revision: number; data: typeof data } = { revision: 1, data }
    let sequence = 0
    let backedUp = false
    let credential = ''
    const history: { sequence: number; scope: string }[] = []
    Object.assign(window, {
      isTauri: true,
      __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => undefined },
      __TAURI_INTERNALS__: {
        transformCallback: () => 1,
        invoke: async (command: string, args: {
          data?: typeof data; token?: string; body?: { cursor: number; scope: string; operations: {
            opId: string; kind: string; entity: string; scope: string; payload: unknown }[] }
        }) => {
          if (command === 'read_workspace') return saved
          if (command === 'write_workspace') {
            saved = { revision: saved.revision + 1, data: args.data! }
            return saved.revision
          }
          if (command === 'pi_backup_workspace') { backedUp = true; return }
          if (command === 'pi_store_credential') {
            if (!backedUp) throw new Error('Missing enrollment backup')
            credential = args.token ?? ''
            return
          }
          if (command === 'pi_forget_credential') { credential = ''; return }
          if (command === 'pi_request') {
            if (localStorage.getItem('pi-test-offline')) throw new Error('HarshyPi is unavailable.')
            if (!credential && !args.token) throw new Error('Missing device credential.')
            if (!args.body) return device
            const { scope, cursor, operations } = args.body
            const receipts = operations.map(({ opId, kind, entity, payload }) => {
              const record = { sequence: ++sequence, revision: 1, scope, kind, entity, payload }
              history.push(record)
              return { opId, status: 'accepted', record }
            })
            return { ...device, more: false, cursor: sequence, receipts,
              changes: history.filter((item) => item.scope === scope && item.sequence > cursor) }
          }
          if (command === 'desktop_status') return { version: '0.3.0', tray: false, windowVisible: true,
            quickAddRegistered: false, notificationPermission: 'disabled', notificationError: null }
          return false
        },
      },
    })
  }, { data: initial, device: identity })
  await page.goto('/#/settings')
  const sync = page.locator('#synchronization')
  await sync.getByLabel('Device credential').fill('li_' + 'A'.repeat(43))
  await sync.getByRole('button', { name: 'Test connection' }).click()
  await expect(sync.getByText('Connected as Test laptop.')).toBeVisible()
  await sync.getByRole('button', { name: 'Preview merge' }).click()
  await expect(page.getByRole('dialog', { name: 'Review synchronization merge' })).toBeVisible()
  await page.getByRole('button', { name: 'Back up and connect' }).click()
  await expect(sync.getByText(identity.deviceId)).toBeVisible()
  await expect(page.getByRole('link', { name: 'Synced. Open synchronization settings' })).toBeVisible()

  await page.evaluate(() => localStorage.setItem('pi-test-offline', '1'))
  await page.getByRole('link', { name: 'My Tasks', exact: true }).click()
  await page.getByRole('button', { name: 'New task' }).click()
  await page.getByLabel('Title', { exact: true }).fill('Work on circuits offline')
  await page.getByRole('button', { name: 'Create task' }).click()
  await expect(page.getByText('Work on circuits offline', { exact: true })).toBeVisible()
  await page.getByRole('link', { name: /Open synchronization settings/ }).click()
  await expect(sync.getByText('HarshyPi is unavailable.')).toBeVisible()
  const pending = sync.locator('dl > div').filter({ hasText: 'Pending uploads' }).locator('dd')
  await expect(pending).toHaveText(/^[1-9]\d*$/)

  await page.evaluate(() => localStorage.removeItem('pi-test-offline'))
  await sync.getByRole('button', { name: 'Sync now' }).click()
  await expect(pending).toHaveText('0')
  await expect(page.getByRole('link', { name: 'Synced. Open synchronization settings' })).toBeVisible()
})
