import { vt } from '../../lib/fault-seeds.mjs';

/** @type {import('../../lib/fault-registry.mjs').RuleFault} */
const fault = {
  kind: 'rule',
  name: 'vitest: setTimeout sleep',
  file: 'tests/unit/seeded-sleep.test.ts',
  content: vt(
    "test('seeded', async () => {\n  await new Promise((resolve) => setTimeout(resolve, 50));\n  expect(1).toBe(1);\n});",
  ),
  rules: ['no-restricted-syntax'],
};

export default fault;
