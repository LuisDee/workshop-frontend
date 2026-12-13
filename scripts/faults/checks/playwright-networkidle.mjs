import { pwTest } from '../../lib/fault-seeds.mjs';

/** @type {import('../../lib/fault-registry.mjs').RuleFault} */
const fault = {
  kind: 'rule',
  name: 'playwright: networkidle',
  file: 'tests/e2e/seeded-networkidle.spec.ts',
  content: pwTest(
    "  await page.goto('/', { waitUntil: 'networkidle' });\n  await expect(page).toHaveTitle('Workshop');",
  ),
  rules: ['playwright/no-networkidle'],
};

export default fault;
