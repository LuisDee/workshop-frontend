import { pw } from '../../lib/fault-seeds.mjs';

/** @type {import('../../lib/fault-registry.mjs').RuleFault} */
const fault = {
  kind: 'rule',
  name: 'playwright: test with no assertion',
  file: 'tests/e2e/seeded-no-assertion.spec.ts',
  content: pw(
    "test('seeded', async ({ page }) => {\n  await page.goto('/');\n});",
    "import { test } from './fixtures';",
  ),
  rules: ['playwright/expect-expect'],
};

export default fault;
