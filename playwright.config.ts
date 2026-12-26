import { defineConfig, devices } from '@playwright/test'
import { EMPTY_STATE } from './test/e2e/db.ts'

const PORT = 5179
// A second server on a database with no rows but the migrations' own, for the first editor's flow.
const EMPTY_PORT = 5178
const EMPTY_SITE = '**/empty-site.spec.ts'

// The flows share one local database, so they run one at a time.
// `pnpm test:e2e` resets and seeds that database, and adds the made-up council
// in test/e2e/fixture.json, before Playwright starts.
export default defineConfig({
  testDir: 'test/e2e',
  globalSetup: './test/e2e/global-setup.ts',
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'off',
  },
  projects: [
    { name: 'chromium', testIgnore: EMPTY_SITE, use: { ...devices['Desktop Chrome'] } },
    { name: 'empty site', testMatch: EMPTY_SITE, use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${EMPTY_PORT}` } },
  ],
  webServer: [
    { port: PORT, state: '' },
    { port: EMPTY_PORT, state: EMPTY_STATE },
  ].map(({ port, state }) => ({
    command: `pnpm exec vite --port ${port} --strictPort`,
    env: { LOCAL_STATE: state },
    url: `http://localhost:${port}`,
    reuseExistingServer: false,
    timeout: 120_000,
  })),
})
