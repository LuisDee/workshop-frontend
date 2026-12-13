import { vt } from '../../lib/fault-seeds.mjs';

/** @type {import('../../lib/fault-registry.mjs').RuleFault} */
const fault = {
  kind: 'rule',
  name: 'vitest: test with no assertion',
  file: 'tests/unit/seeded-no-assertion.test.ts',
  content: vt(
    "test('seeded', () => {\n  Math.max(1, 2);\n});",
    "import { test } from 'vitest';",
  ),
  rules: ['vitest/expect-expect'],
};

export default fault;
