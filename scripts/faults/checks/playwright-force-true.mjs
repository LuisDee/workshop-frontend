import { pwPage } from '../../lib/fault-seeds.mjs';

/** @type {import('../../lib/fault-registry.mjs').RuleFault} */
const fault = {
  kind: 'rule',
  name: 'playwright: force: true',
  file: 'tests/e2e/seeded-force.spec.ts',
  content: pwPage(
    "  await page.getByRole('link').first().click({ force: true });",
  ),
  rules: ['playwright/no-force-option', 'playwright/no-nth-methods'],
};

export default fault;
