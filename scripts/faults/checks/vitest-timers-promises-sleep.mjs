import { vt } from '../../lib/fault-seeds.mjs';

/** @type {import('../../lib/fault-registry.mjs').RuleFault} */
const fault = {
  kind: 'rule',
  name: 'vitest: timers/promises sleep',
  file: 'tests/unit/seeded-timers-import.test.ts',
  content: vt(
    "test('seeded', async () => {\n  await setTimeout(50);\n  expect(1).toBe(1);\n});",
    "import { setTimeout } from 'node:timers/promises';\nimport { expect, test } from 'vitest';",
  ),
  rules: ['no-restricted-syntax'],
};

export default fault;
