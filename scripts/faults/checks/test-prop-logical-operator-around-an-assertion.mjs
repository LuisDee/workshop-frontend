import { propTest } from '../../lib/fault-seeds.mjs';

/** @type {import('../../lib/fault-registry.mjs').RuleFault} */
const fault = {
  kind: 'rule',
  name: 'test.prop: logical operator around an assertion',
  file: 'tests/unit/seeded-prop-logical.test.ts',
  content: propTest('  expect(n > 0 && n < 5).toBe(true);'),
  rules: ['no-restricted-syntax'],
};

export default fault;
