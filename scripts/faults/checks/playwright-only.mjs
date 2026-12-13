import { pw } from '../../lib/fault-seeds.mjs';

/** @type {import('../../lib/fault-registry.mjs').RuleFault} */
const fault = {
  kind: 'rule',
  name: 'playwright: .only',
  file: 'tests/e2e/seeded-only.spec.ts',
  content: pw(
    "test.only('seeded', async ({ page }) => {\n  await page.goto('/');\n  await expect(page).toHaveTitle('Workshop');\n});",
  ),
  rules: ['playwright/no-focused-test'],
};

export default fault;
