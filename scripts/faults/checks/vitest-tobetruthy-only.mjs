import { vtTest } from '../../lib/fault-seeds.mjs';

/** @type {import('../../lib/fault-registry.mjs').RuleFault} */
const fault = {
  kind: 'rule',
  name: 'vitest: toBeTruthy only',
  file: 'tests/unit/seeded-truthy.test.ts',
  content: vtTest('  expect(1 + 1).toBeTruthy();'),
  rules: ['vitest/no-restricted-matchers'],
};

export default fault;
