import { vtTest } from '../../lib/fault-seeds.mjs';

/** @type {import('../../lib/fault-registry.mjs').RuleFault} */
const fault = {
  kind: 'rule',
  name: 'vitest: conditional around an assertion',
  file: 'tests/unit/seeded-conditional.test.ts',
  content: vtTest(
    '  const value = Math.random();\n  if (value > 0.5) {\n    expect(value).toBe(1);\n  }',
  ),
  rules: ['vitest/no-conditional-expect', 'vitest/no-conditional-in-test'],
};

export default fault;
