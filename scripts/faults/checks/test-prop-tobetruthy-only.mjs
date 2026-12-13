import { propTest } from '../../lib/fault-seeds.mjs';

/** @type {import('../../lib/fault-registry.mjs').RuleFault} */
const fault = {
  kind: 'rule',
  name: 'test.prop: toBeTruthy only',
  file: 'tests/unit/seeded-prop-truthy.test.ts',
  content: propTest('  expect(n).toBeTruthy();'),
  rules: ['vitest/no-restricted-matchers'],
};

export default fault;
