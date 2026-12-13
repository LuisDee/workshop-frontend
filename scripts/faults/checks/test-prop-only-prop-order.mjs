import { vt } from '../../lib/fault-seeds.mjs';

/** @type {import('../../lib/fault-registry.mjs').RuleFault} */
const fault = {
  kind: 'rule',
  name: 'test.prop: only.prop order',
  file: 'tests/unit/seeded-only-prop.test.ts',
  content: vt(
    "test.only.prop([fc.integer()])('seeded', (n) => {\n  expect(n).toBe(n);\n});",
    "import { fc, test } from '@fast-check/vitest';\nimport { expect } from 'vitest';",
  ),
  rules: ['no-restricted-syntax', 'vitest/no-standalone-expect'],
};

export default fault;
