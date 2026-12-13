import { pwTest } from '../../lib/fault-seeds.mjs';

/** @type {import('../../lib/fault-registry.mjs').RuleFault} */
const fault = {
  kind: 'rule',
  name: 'playwright: toBeTruthy only',
  file: 'tests/e2e/seeded-truthy.spec.ts',
  content: pwTest(
    "  await page.goto('/');\n  expect(await page.title()).toBeTruthy();",
  ),
  rules: ['playwright/no-restricted-matchers'],
};

export default fault;
