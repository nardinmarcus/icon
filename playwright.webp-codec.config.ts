import { defineConfig, devices } from '@playwright/test'

/*
 * Issue #119 WebP codec browser evidence. Runs the committed encoder worker in a
 * real browser engine against the built dist artifact (vite preview). One local
 * engine gate; additional engine rows follow the host-bound browser matrix policy
 * (#251) and belong to the issue-close tier, not PR CI.
 */
export default defineConfig({
  testDir: './tests/e2e',
  testMatch: 'webp-codec.spec.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4173',
    reuseExistingServer: !process.env.CI,
    url: 'http://127.0.0.1:4173',
  },
})
