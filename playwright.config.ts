import { defineConfig } from '@playwright/test'

const port = Number(process.env.LOCK_IT_E2E_PORT ?? 4173)
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('LOCK_IT_E2E_PORT must be a valid local port.')
const testUrl = `http://127.0.0.1:${port}`

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  retries: 0,
  use: {
    baseURL: testUrl,
    channel: process.env.LOCK_IT_USE_EDGE ? 'msedge' : undefined,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: (process.env.LOCK_IT_E2E_PREBUILT ? '' : 'npm run build && ') +
      `node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port ${port} --strictPort`,
    url: testUrl,
    reuseExistingServer: false,
    timeout: 120_000,
  },
})
