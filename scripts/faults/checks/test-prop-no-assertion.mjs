import { vt } from '../../lib/fault-seeds.mjs';

/** @type {import('../../lib/fault-registry.mjs').RuleFault} */
const fault = {
  kind: 'rule',
  name: 'test.prop: no assertion',
  file: 'tests/unit/seeded-prop-no-assertion.test.ts',
  content: vt(
    "test.prop([fc.integer()])('seeded', (n) => {\n  Math.abs(n);\n});",
    "import { fc, test } from '@fast-check/vitest';",
  ),
  rules: ['no-restricted-syntax'],
};

export default fault;
