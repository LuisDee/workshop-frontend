import { propTest } from '../../lib/fault-seeds.mjs';

/** @type {import('../../lib/fault-registry.mjs').RuleFault} */
const fault = {
  kind: 'rule',
  name: 'test.prop: ternary around an assertion',
  file: 'tests/unit/seeded-prop-ternary.test.ts',
  content: propTest('  expect(n > 0 ? n : -n).toBeGreaterThanOrEqual(0);'),
  rules: ['no-restricted-syntax'],
};

export default fault;
