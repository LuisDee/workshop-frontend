import { pw } from '../../lib/fault-seeds.mjs';

/** @type {import('../../lib/fault-registry.mjs').RuleFault} */
const fault = {
  kind: 'rule',
  name: 'phone size: typed viewport in a test',
  file: 'tests/e2e/seeded-phone-viewport.spec.ts',
  content: pw(
    "test.use({ viewport: { width: 390, height: 844 } });\n\ntest('seeded', async ({ page }) => {\n  await page.goto('/');\n  await expect(page).toHaveTitle('Workshop');\n});",
  ),
  rules: ['no-restricted-syntax'],
};

export default fault;
