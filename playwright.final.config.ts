import { defineConfig } from '@playwright/test'
import baseConfig from './playwright.config'

// #226 final-round verification harness: private strictPort preview with
// reuseExistingServer disabled, so runs can never attach to an orphaned
// preview server from another worktree (campaign hazard).
const base = baseConfig as { use?: Record<string, unknown> }

export default defineConfig({
  ...base,
  use: {
    ...(base.use ?? {}),
    baseURL: 'http://127.0.0.1:4477',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4477 --strictPort',
    url: 'http://127.0.0.1:4477',
    reuseExistingServer: false,
    timeout: 60_000,
  },
})
