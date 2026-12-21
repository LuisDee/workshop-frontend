import {
  defineConfig,
  devices,
  type PlaywrightTestProject,
} from '@playwright/test';
import {
  ANDROIDS,
  IN_APP_HEIGHT_CUT,
  IPHONES,
  slugOf,
} from './scripts/phones.mjs';

const { CI } = process.env;

function deviceOf(key: string) {
  const device = devices[key];
  if (!device) throw new Error(`Playwright has no device named ${key}`);
  return device;
}

function iphoneProjects(): PlaywrightTestProject[] {
  return IPHONES.flatMap((key) => {
    const device = deviceOf(key);
    const slug = slugOf(key);
    return [
      {
        name: `phone-${slug}`,
        testDir: 'tests/e2e',
        use: { ...device, browserName: 'webkit' as const },
      },
      {
        name: `phone-${slug}-in-app`,
        testDir: 'tests/e2e',
        tag: '@in-app',
        use: {
          ...device,
          browserName: 'webkit' as const,
          viewport: {
            width: device.viewport.width,
            height: device.viewport.height - IN_APP_HEIGHT_CUT,
          },
        },
      },
    ];
  });
}

const androidProjects: PlaywrightTestProject[] = ANDROIDS.map((key) => ({
  name: `phone-${slugOf(key)}`,
  testDir: 'tests/e2e',
  use: { ...deviceOf(key) },
}));

export default defineConfig({
  testDir: 'tests',
  outputDir: 'test-results',
  timeout: 90_000,
  retries: 0,
  fullyParallel: true,
  ...(CI ? {} : { workers: 2 }),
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
      name: 'firefox-desktop',
      testDir: 'tests/e2e',
      use: {
        ...devices['Desktop Firefox'],
        viewport: { width: 1440, height: 900 },
      },
    },
    ...iphoneProjects(),
    ...androidProjects,
    {
      name: 'filmstrip',
      testDir: 'tests/filmstrip',
      timeout: 480_000,
      use: { ...devices['Desktop Chrome'] },
    },
    { name: 'sandbox', testDir: 'tests/sandbox' },
  ],
});
