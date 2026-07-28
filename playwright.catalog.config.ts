import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './tests/catalog',
  fullyParallel: false,
  forbidOnly: true,
  workers: 1,
  retries: 0,
  timeout: 600_000,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:4191',
    trace: 'off',
  },
  projects: [{
    name: 'chromium-catalog-consumer',
    use: { ...devices['Desktop Chrome'] },
  }],
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 4191 --strictPort',
    reuseExistingServer: false,
    url: 'http://127.0.0.1:4191',
  },
})
