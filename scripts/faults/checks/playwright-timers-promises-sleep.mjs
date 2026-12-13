import { pw } from '../../lib/fault-seeds.mjs';

/** @type {import('../../lib/fault-registry.mjs').RuleFault} */
const fault = {
  kind: 'rule',
  name: 'playwright: timers/promises sleep',
  file: 'tests/e2e/seeded-timers-import.spec.ts',
  content: pw(
    "test('seeded', async ({ page }) => {\n  await page.goto('/');\n  await setTimeout(500);\n  await expect(page).toHaveTitle('Workshop');\n});",
    "import { setTimeout } from 'node:timers/promises';\nimport { test, expect } from './fixtures';",
  ),
  rules: ['no-restricted-syntax'],
};

export default fault;
