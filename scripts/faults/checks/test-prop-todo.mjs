import { vt } from '../../lib/fault-seeds.mjs';

/** @type {import('../../lib/fault-registry.mjs').RuleFault} */
const fault = {
  kind: 'rule',
  name: 'test.prop: .todo',
  file: 'tests/unit/seeded-prop-todo.test.ts',
  content: vt(
    "test.prop.todo([fc.integer()])('seeded', (n) => {\n  expect(n).toBe(n);\n});",
    "import { fc, test } from '@fast-check/vitest';\nimport { expect } from 'vitest';",
  ),
  rules: [
    '@typescript-eslint/no-unsafe-call',
    'no-restricted-syntax',
    'vitest/no-standalone-expect',
  ],
};

export default fault;
