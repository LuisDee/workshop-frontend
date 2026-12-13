import { pw } from '../../lib/fault-seeds.mjs';

/** @type {import('../../lib/fault-registry.mjs').RuleFault} */
const fault = {
  kind: 'rule',
  name: 'playwright: unconditional .skip',
  file: 'tests/e2e/seeded-skip-test.spec.ts',
  content: pw(
    "test.skip('seeded', async ({ page }) => {\n  await page.goto('/');\n  await expect(page).toHaveTitle('Workshop');\n});",
  ),
  rules: ['playwright/no-skipped-test'],
};

export default fault;
