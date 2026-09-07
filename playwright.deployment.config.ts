import { defineConfig, devices } from '@playwright/test'

const requestedBrowser = process.env.ICON_DEPLOYMENT_BROWSER ?? 'chrome'
const browserUse = {
  chrome: { ...devices['Desktop Chrome'], channel: 'chrome' as const },
  edge: { ...devices['Desktop Edge'], channel: 'msedge' as const },
  chromium: { ...devices['Desktop Chrome'] },
  firefox: { ...devices['Desktop Firefox'] },
  webkit: { ...devices['Desktop Safari'] },
}[requestedBrowser]

if (!browserUse) throw new Error('ICON_DEPLOYMENT_BROWSER must be chrome, edge, chromium, firefox, or webkit.')

export default defineConfig({
  testDir: './tests/deployment',
  testMatch: 'deployed-browser.spec.ts',
  fullyParallel: false,
  forbidOnly: true,
  workers: 1,
  retries: 0,
  // Edge warm-up (≤30s) + fresh-deploy first activation (≤180s) + full online/offline readback.
  timeout: 270_000,
  reporter: 'list',
  use: {
    ...browserUse,
    baseURL: process.env.ICON_DEPLOYED_ORIGIN ?? 'https://invalid.example',
    trace: 'retain-on-failure',
  },
  projects: [{ name: `deployment-${requestedBrowser}`, use: browserUse }],
})
