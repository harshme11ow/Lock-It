import { expect, test, type Page } from '@playwright/test'
import { defaultPreferences, emptyWorkspace } from '../src/domain/model'
import { projectWorkspace } from '../src/domain/piSync'
import type { RemoteRecord } from '../src/domain/piState'

const identity = { serverId: '1ca2fe0b-c60d-4f57-b082-c397d9d2e242', deviceId: '5cb21b07-89f9-401c-a3d6-a26af688a78a',
  deviceName: 'Test laptop', schema: 1, policy: 1 }

async function mockDesktop(page: Page, options: {
  fresh?: boolean; offline?: boolean; existingServerProfile?: boolean; intentions?: boolean
} = {}) {
  const initial = emptyWorkspace()
  if (!options.fresh) initial.preferences = { ...defaultPreferences(), name: 'Casey', zone: 'UTC' }
  const serverData = emptyWorkspace()
  serverData.preferences = { ...defaultPreferences(), name: 'Saved Profile', zone: 'UTC', planning: '07:00' }
  const profile = projectWorkspace(serverData, ['core']).get('profile:profile')!
  const changes: RemoteRecord[] = options.existingServerProfile ? [{ ...profile, revision: 1, sequence: 1 }] : []
  await page.addInitScript(({ data, device, fresh, offline, changes }) => {
    if (!fresh) localStorage.setItem('lock-it-mode', 'personal')
    if (offline) localStorage.setItem('pi-test-offline', '1')
    Object.defineProperty(navigator, 'userAgent', { value: 'Windows test WebView' })
    let saved: { revision: number; data: typeof data } = { revision: 1, data }
    let sequence = changes.length
    let backedUp = false
    let credential = ''
    const history: { sequence: number; scope: string }[] = [...changes]
    Object.assign(window, {
      isTauri: true,
      __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => undefined },
      __TAURI_INTERNALS__: {
        metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
        transformCallback: () => 1,
        invoke: async (command: string, args: {
          data?: typeof data; token?: string; body?: { cursor: number; scope: string; operations: {
            opId: string; kind: string; entity: string; scope: string; payload: unknown }[] }
        }) => {
          if (command === 'read_workspace') return saved
          if (command === 'write_workspace') {
            if (args.data?.piSync && !backedUp) throw new Error('Missing enrollment backup')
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
          if (command === 'pi_auto_enroll') {
            if (localStorage.getItem('pi-test-offline')) throw new Error('HarshyPi is unavailable.')
            credential = 'native-fixture'
            return device
          }
          if (command === 'pi_request') {
            if (localStorage.getItem('pi-test-offline')) throw new Error('HarshyPi is unavailable.')
            if (!credential && !args.token) throw new Error('Missing device credential.')
            if (!args.body) return device
            const { scope, cursor, operations } = args.body
            const exchanges: string[] = JSON.parse(sessionStorage.getItem('pi-test-exchanges') ?? '[]')
            sessionStorage.setItem('pi-test-exchanges', JSON.stringify([...exchanges, scope]))
            if (scope === 'intentions' && !device.intentions) throw new Error('Unknown synchronization scope.')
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
  }, { data: initial, device: { ...identity, intentions: options.intentions || undefined }, changes,
    fresh: options.fresh ?? false, offline: options.offline ?? false })
}

test('enrolls from Settings, queues an offline task, and clears the queue after reconnecting', async ({ page }) => {
  await mockDesktop(page)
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

test('first launch opens workspace setup and restores the profile automatically after reconnecting', async ({ page }) => {
  await mockDesktop(page, { fresh: true, offline: true, existingServerProfile: true })
  await page.goto('/')
  const setup = page.getByRole('dialog', { name: 'Set up your workspace' })
  await expect(setup).toBeVisible()
  await setup.getByLabel('Display name').fill('New desktop')
  await expect(setup.getByRole('checkbox', { name: 'Sync across my computers' })).toBeChecked()
  await setup.getByRole('button', { name: 'Set up workspace' }).click()
  await expect(page.getByRole('heading', { name: 'Overview', exact: true })).toBeVisible()
  await expect(page.getByText('HarshyPi is unavailable.')).toBeVisible()
  await expect(page.locator('.profile-name')).toHaveText('New desktop')

  await page.evaluate(() => {
    localStorage.removeItem('pi-test-offline')
    window.dispatchEvent(new Event('online'))
  })
  await expect(page.getByRole('link', { name: 'Synced. Open synchronization settings' })).toBeVisible()
  await expect(page.locator('.profile-name')).toHaveText('Saved Profile')
  await expect(page.getByText('HarshyPi is unavailable.')).toHaveCount(0)
})

test('first launch can create a workspace just on this computer', async ({ page }) => {
  await mockDesktop(page, { fresh: true, offline: true })
  await page.goto('/')
  const setup = page.getByRole('dialog', { name: 'Set up your workspace' })
  await setup.getByLabel('Display name').fill('Local workspace')
  await setup.getByRole('checkbox', { name: 'Sync across my computers' }).uncheck()
  await setup.getByRole('button', { name: 'Create local workspace' }).click()
  await expect(page.getByRole('heading', { name: 'Overview', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Connect workspace' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Use this computer only' })).toHaveCount(0)
})

test('a legacy HarshyPi can enroll and keep core sync when private Intentions are selected', async ({ page }) => {
  await mockDesktop(page)
  await page.goto('/#/settings')
  const sync = page.locator('#synchronization')
  await sync.getByLabel('Device credential').fill('li_' + 'A'.repeat(43))
  await sync.getByRole('checkbox', { name: 'Intentions, directives, training, and private reviews' }).check()
  await sync.getByRole('button', { name: 'Preview merge' }).click()
  await expect(page.getByText('Core synchronization can start now.')).toBeVisible()
  await page.getByRole('button', { name: 'Back up and connect' }).click()
  await expect(sync.getByText('HarshyPi needs an update to receive Intentions.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Synced. Open synchronization settings' })).toBeVisible()
})

test('a capable service receives Intentions exchanges only while the device has opted in', async ({ page }) => {
  await mockDesktop(page, { intentions: true })
  await page.goto('/#/settings')
  const sync = page.locator('#synchronization')
  const consent = sync.getByRole('checkbox', { name: 'Intentions, directives, training, and private reviews' })
  const exchanges = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('pi-test-exchanges') ?? '[]') as string[])
  const synced = page.getByRole('link', { name: 'Synced. Open synchronization settings' })

  await sync.getByLabel('Device credential').fill('li_' + 'A'.repeat(43))
  await sync.getByRole('button', { name: 'Preview merge' }).click()
  await page.getByRole('button', { name: 'Back up and connect' }).click()
  await expect(synced).toBeVisible()
  expect(await exchanges()).not.toContain('intentions')

  await consent.check()
  await sync.getByRole('button', { name: 'Save sync settings' }).click()
  await expect.poll(exchanges).toContain('intentions')
  await expect(synced).toBeVisible()

  await consent.uncheck()
  const before = (await exchanges()).length
  await sync.getByRole('button', { name: 'Save sync settings' }).click()
  await expect.poll(async () => (await exchanges()).slice(before)).toContain('core')
  await expect(synced).toBeVisible()
  expect((await exchanges()).slice(before)).not.toContain('intentions')
})
