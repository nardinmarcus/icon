// #226 webkit round-2 verification harness: private strictPort preview with
// reuseExistingServer disabled (campaign orphan-preview hazard).
import { defineConfig } from '@playwright/test'
import baseConfig from './playwright.config'

const base = baseConfig as { use?: Record<string, unknown> }

export default defineConfig({
  ...base,
  use: {
    ...(base.use ?? {}),
    baseURL: 'http://127.0.0.1:4481',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4481 --strictPort',
    url: 'http://127.0.0.1:4481',
    reuseExistingServer: false,
    timeout: 60_000,
  },
})
