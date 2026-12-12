import { defineConfig, devices } from '@playwright/test';

const { CI } = process.env;

export default defineConfig({
  testDir: 'tests',
  outputDir: 'test-results',
  retries: 0,
  fullyParallel: true,
  forbidOnly: !!CI,
  use: {
    trace: 'retain-on-failure',
    video: 'retain-on-failure',
    serviceWorkers: 'block',
  },
  webServer: {
    command: 'npm run build && npm run preview -- --port 0 --ignore-lock',
    wait: { stdout: /Local\s+http:\/\/localhost:(?<preview_port>\d+)/ },
    reuseExistingServer: false,
    timeout: 120_000,
  },
  projects: [
    {
      name: 'offline-desktop',
      testDir: 'tests/e2e',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: 'offline-phone',
      testDir: 'tests/e2e',
      use: { ...devices['iPhone 15'], browserName: 'webkit' },
    },
    {
      name: 'filmstrip',
      testDir: 'tests/filmstrip',
      timeout: 240_000,
      use: { ...devices['Desktop Chrome'] },
    },
    { name: 'sandbox', testDir: 'tests/sandbox' },
  ],
});
