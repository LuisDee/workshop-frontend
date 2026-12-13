/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'browser matrix loses the Firefox desktop row',
  file: 'playwright.config.ts',
  edit: {
    from: `    {
      name: 'firefox-desktop',
      testDir: 'tests/e2e',
      use: {
        ...devices['Desktop Firefox'],
        viewport: { width: 1440, height: 900 },
      },
    },
`,
    to: '',
  },
  command: 'test:unit -- tests/unit/phone-matrix.test.ts',
};

export default fault;
