import { defineConfig, devices } from '@playwright/test'

/*
 * Issue #121 combined maximum Extras Bundle calibration. Drives the
 * production build (vite preview) in Chromium through the real Workbench
 * request path — the terminable compile worker runtime — with the accepted
 # envelope performance environment: production build, Chromium, single
 * worker, retries 0, service-worker controller off, 1440x900, fixed source,
 * 3 warmup + 20 measured, nearest-rank P50/P95/max. One local calibration
 * gate; not part of PR CI.
 */
export default defineConfig({
  testDir: './tests/performance',
  testMatch: 'extras-bundle.spec.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60 * 60 * 1000,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:4177',
    trace: 'retain-on-failure',
    viewport: { width: 1440, height: 900 },
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        launchOptions: {
          args: ['--enable-precise-memory-info'],
        },
      },
    },
  ],
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4177',
    reuseExistingServer: !process.env.CI,
    url: 'http://127.0.0.1:4177',
  },
})
