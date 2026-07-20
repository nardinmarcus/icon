import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './tests/golden',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: 'line',
  outputDir: '.tmp/playwright-golden',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: 'http://127.0.0.1:4174',
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
    colorScheme: 'light',
    locale: 'en-US',
    timezoneId: 'UTC',
    launchOptions: { args: ['--force-color-profile=srgb'] },
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'canonical-chromium' }],
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4174',
    reuseExistingServer: false,
    url: 'http://127.0.0.1:4174',
  },
})
