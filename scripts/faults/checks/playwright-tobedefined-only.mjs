import { pwTest } from '../../lib/fault-seeds.mjs';

/** @type {import('../../lib/fault-registry.mjs').RuleFault} */
const fault = {
  kind: 'rule',
  name: 'playwright: toBeDefined only',
  file: 'tests/e2e/seeded-defined.spec.ts',
  content: pwTest(
    "  await page.goto('/');\n  expect(await page.title()).toBeDefined();",
  ),
  rules: ['playwright/no-restricted-matchers'],
};

export default fault;
