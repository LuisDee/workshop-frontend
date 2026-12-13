import { pwTest } from '../../lib/fault-seeds.mjs';

/** @type {import('../../lib/fault-registry.mjs').RuleFault} */
const fault = {
  kind: 'rule',
  name: 'playwright: snapshot with options only',
  file: 'tests/e2e/seeded-unnamed-options-screenshot.spec.ts',
  content: pwTest(
    "  await page.goto('/');\n  await expect(page).toHaveScreenshot({ fullPage: true });",
  ),
  rules: ['no-restricted-syntax'],
};

export default fault;
