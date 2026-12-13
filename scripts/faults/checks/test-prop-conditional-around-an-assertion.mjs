import { propTest } from '../../lib/fault-seeds.mjs';

/** @type {import('../../lib/fault-registry.mjs').RuleFault} */
const fault = {
  kind: 'rule',
  name: 'test.prop: conditional around an assertion',
  file: 'tests/unit/seeded-prop-conditional.test.ts',
  content: propTest('  if (n > 0) {\n    expect(n).toBeGreaterThan(0);\n  }'),
  rules: ['no-restricted-syntax'],
};

export default fault;
