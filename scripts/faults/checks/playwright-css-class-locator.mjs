import { pwTest } from '../../lib/fault-seeds.mjs';

/** @type {import('../../lib/fault-registry.mjs').RuleFault} */
const fault = {
  kind: 'rule',
  name: 'playwright: CSS class locator',
  file: 'tests/e2e/seeded-css-class.spec.ts',
  content: pwTest(
    "  await page.goto('/');\n  await expect(page.locator('.title')).toHaveText('Workshop');",
  ),
  rules: ['playwright/no-raw-locators'],
};

export default fault;
