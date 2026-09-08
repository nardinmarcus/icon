import { defineConfig, devices } from '@playwright/test'

/*
 * Issue #120 Extras SVG browser evidence. Drives the production build (vite
 * preview) through the real Workbench request path and reproduces the
 * committed SVG golden vectors byte-for-byte. One local engine gate;
 * additional engine rows follow the host-bound browser matrix policy (#251)
 * and belong to the issue-close tier, not PR CI.
 */
export default defineConfig({
  testDir: './tests/e2e',
  testMatch: 'svg-extras.spec.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:4175',
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4175',
    reuseExistingServer: !process.env.CI,
    url: 'http://127.0.0.1:4175',
  },
})
