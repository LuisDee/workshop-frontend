import { pw } from '../../lib/fault-seeds.mjs';

/** @type {import('../../lib/fault-registry.mjs').RuleFault} */
const fault = {
  kind: 'rule',
  name: 'playwright: .skip without a reason',
  file: 'tests/e2e/seeded-skip.spec.ts',
  content: pw(
    "test.skip(true);\n\ntest('seeded', async ({ page }) => {\n  await page.goto('/');\n  await expect(page).toHaveTitle('Workshop');\n});",
  ),
  rules: ['playwright/require-annotation-reason'],
};

export default fault;
