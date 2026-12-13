/** @type {import('../../lib/fault-registry.mjs').RuleFault} */
const fault = {
  kind: 'rule',
  name: 'phone size: typed viewport in playwright.config.ts',
  file: 'playwright.config.ts',
  edit: {
    from: "{ name: 'sandbox', testDir: 'tests/sandbox' },",
    to: "{ name: 'sandbox', testDir: 'tests/sandbox' },\n    { name: 'typed', testDir: 'tests/e2e', use: { viewport: { width: 375, height: 667 } } },",
  },
  rules: ['no-restricted-syntax'],
};

export default fault;
