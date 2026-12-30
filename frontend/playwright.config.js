import { defineConfig } from '@playwright/test'
import { randomBytes } from 'node:crypto'

const isolated = process.env.E2E_ISOLATED === '1' || !process.env.E2E_BASE_URL
if (isolated) process.env.E2E_OFFICE_PASSWORD ??= randomBytes(24).toString('hex')

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.js',
  forbidOnly: Boolean(process.env.CI),
  workers: isolated ? 1 : undefined,
  use: { baseURL: isolated ? 'http://127.0.0.1:5174' : process.env.E2E_BASE_URL },
  webServer: isolated ? [
    {
      command: 'python e2e/serve.py',
      url: 'http://127.0.0.1:8011/api/health/',
      reuseExistingServer: false,
    },
    {
      command: 'npm run dev -- --host 127.0.0.1 --port 5174 --strictPort',
      url: 'http://127.0.0.1:5174',
      env: { API_PROXY_TARGET: 'http://127.0.0.1:8011' },
      reuseExistingServer: false,
    },
  ] : undefined,
})
