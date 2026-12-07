import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  retries: 0,
  use: {
    baseURL: 'http://127.0.0.1:4173',
    channel: process.env.LOCK_IT_USE_EDGE ? 'msedge' : undefined,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: (process.env.LOCK_IT_E2E_PREBUILT ? '' : 'npm run build && ') + 'npm run preview',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: false,
    timeout: 120_000,
  },
})
