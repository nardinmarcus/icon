import { defineConfig, devices } from '@playwright/test'

// Parallel worktrees must not test each other's build: outside CI an existing
// server on the port is reused, so give each worktree its own E2E_PORT.
const e2ePort = Number(process.env.E2E_PORT ?? 4173)

export default defineConfig({
  testDir: './tests/e2e',
  // iconify-offline.spec.ts is the #109 R5 direct-seam harness: it requires
  // window.__icon109DirectSeam, which only playwright.direct-seam.config.ts
  // serves (vite dev server, port 4319). Under this default built-app config
  // it could never pass, so it is excluded here and run via its dedicated
  // config: `npm run test:e2e:direct-seam`.
  testIgnore: 'tests/e2e/iconify-offline.spec.ts',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  // #240: the candidate-grade full-serial three-engine gate (~20 min) produces
  // a rolling ~1 load-timing flake per run at Playwright's default 5s expect
  // window; assertions are unchanged, only the state-wait window grows.
  expect: { timeout: 15_000 },
  workers: process.env.CI ? 1 : undefined,
  retries: process.env.CI ? 2 : 0,
  reporter: 'html',
  use: {
    baseURL: `http://127.0.0.1:${e2ePort}`,
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'firefox',
      use: { ...devices['Desktop Firefox'] },
    },
    {
      name: 'webkit',
      use: { ...devices['Desktop Safari'] },
    },
  ],
  webServer: {
    command: `npm run preview -- --host 127.0.0.1 --port ${e2ePort} --strictPort`,
    reuseExistingServer: !process.env.CI,
    url: `http://127.0.0.1:${e2ePort}`,
  },
})
