import { vt } from '../../lib/fault-seeds.mjs';

/** @type {import('../../lib/fault-registry.mjs').RuleFault} */
const fault = {
  kind: 'rule',
  name: 'vitest: .skip',
  file: 'tests/unit/seeded-skip.test.ts',
  content: vt("test.skip('seeded', () => {\n  expect(1).toBe(1);\n});"),
  rules: ['vitest/no-disabled-tests'],
};

export default fault;
