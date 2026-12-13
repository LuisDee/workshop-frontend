import { pwTest } from '../../lib/fault-seeds.mjs';

/** @type {import('../../lib/fault-registry.mjs').RuleFault} */
const fault = {
  kind: 'rule',
  name: 'playwright: conditional around an assertion',
  file: 'tests/e2e/seeded-conditional.spec.ts',
  content: pwTest(
    "  await page.goto('/');\n  if (page.url() !== '') {\n    await expect(page).toHaveTitle('Workshop');\n  }",
  ),
  rules: [
    'playwright/no-conditional-expect',
    'playwright/no-conditional-in-test',
  ],
};

export default fault;
