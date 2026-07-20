import { defineConfig, devices } from '@playwright/test'

const executablePath = process.env.ICON_REAL_BROWSER_EXECUTABLE
const label = process.env.ICON_REAL_BROWSER_LABEL ?? 'unconfigured-browser'
const reportPath = process.env.ICON_REAL_BROWSER_REPORT ?? '.tmp/browser-matrix/playwright-report.json'

if (!executablePath) throw new Error('ICON_REAL_BROWSER_EXECUTABLE is required.')

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  forbidOnly: true,
  workers: 1,
  retries: 0,
  timeout: 120_000,
  reporter: [
    ['list'],
    ['json', { outputFile: reportPath }],
  ],
  use: {
    ...devices['Desktop Chrome'],
    baseURL: 'http://127.0.0.1:4193',
    launchOptions: { executablePath },
    trace: 'retain-on-failure',
  },
  projects: [{
    name: label,
    use: { ...devices['Desktop Chrome'], launchOptions: { executablePath } },
  }],
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4193 --strictPort',
    reuseExistingServer: false,
    url: 'http://127.0.0.1:4193',
  },
})
