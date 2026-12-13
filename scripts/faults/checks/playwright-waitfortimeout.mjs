import { pwPage } from '../../lib/fault-seeds.mjs';

/** @type {import('../../lib/fault-registry.mjs').RuleFault} */
const fault = {
  kind: 'rule',
  name: 'playwright: waitForTimeout',
  file: 'tests/e2e/seeded-wait-for-timeout.spec.ts',
  content: pwPage('  await page.waitForTimeout(500);'),
  rules: ['playwright/no-wait-for-timeout'],
};

export default fault;
